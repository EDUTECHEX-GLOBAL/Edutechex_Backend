const crypto = require('crypto');
const SatSubscription = require('../models/SatSubscription');
const CounsellorAccess = require('../models/CounsellorAccess');
const PaymentOtp = require('../models/PaymentOtp');
const { sendPaymentOtp } = require('../services/emailService');

const CURRENCY = process.env.SAT_SUBSCRIPTION_CURRENCY || 'USD';
const PLANS = {
  papers_10: { amount: 1900, paperCount: 10, includesCounselling: false, label: '10 SAT mock papers' },
  papers_100: { amount: 3900, paperCount: 100, includesCounselling: false, label: '100 SAT mock papers' },
  complete: { amount: 6900, paperCount: 149, includesCounselling: true, label: 'All SAT papers and counselling' },
};
const durationDays = Number(process.env.SAT_SUBSCRIPTION_DURATION_DAYS) || 365;
const keyId = process.env.RAZORPAY_KEY_ID;
const keySecret = process.env.RAZORPAY_KEY_SECRET;
const PAYMENT_OTP_TTL_MS = 10 * 60 * 1000;
const PAYMENT_OTP_RESEND_WAIT_MS = 30 * 1000;
const MAX_PAYMENT_OTP_ATTEMPTS = 5;

function hashPaymentOtp(otp) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update(otp).digest('hex');
}

async function requestPaymentOtp(req, res, next) {
  try {
    const planId = typeof req.body?.planId === 'string' ? req.body.planId : '';
    if (!PLANS[planId]) return res.status(400).json({ success: false, message: 'Choose a valid SAT plan.' });

    const now = new Date();
    const previous = await PaymentOtp.findOne({ studentId: req.user.id });
    if (previous && now - previous.lastSentAt < PAYMENT_OTP_RESEND_WAIT_MS) {
      const waitSeconds = Math.ceil((PAYMENT_OTP_RESEND_WAIT_MS - (now - previous.lastSentAt)) / 1000);
      return res.status(429).json({ success: false, message: `Please wait ${waitSeconds} seconds before requesting another code.` });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    await PaymentOtp.findOneAndUpdate({ studentId: req.user.id }, {
      $set: { planId, otpHash: hashPaymentOtp(otp), expiresAt: new Date(now.getTime() + PAYMENT_OTP_TTL_MS), lastSentAt: now, attempts: 0, verifiedAt: null },
    }, { upsert: true, new: true, runValidators: true });

    try {
      await sendPaymentOtp({ email: req.user.email, name: req.user.name, otp });
    } catch (error) {
      await PaymentOtp.deleteOne({ studentId: req.user.id });
      console.error('Payment verification email could not be sent:', error.code || error.message);
      return res.status(502).json({ success: false, message: 'We could not send the verification email. Check your email settings and try again.' });
    }
    return res.json({ success: true, message: `A verification code was sent to ${req.user.email}.` });
  } catch (error) { return next(error); }
}

async function verifyPaymentOtp(req, res, next) {
  try {
    const planId = typeof req.body?.planId === 'string' ? req.body.planId : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    if (!PLANS[planId] || !/^\d{6}$/.test(otp)) return res.status(400).json({ success: false, message: 'Enter the six-digit code from your email.' });

    const record = await PaymentOtp.findOne({ studentId: req.user.id }).select('+otpHash');
    if (!record || record.planId !== planId || record.expiresAt <= new Date()) {
      if (record && record.expiresAt <= new Date()) await record.deleteOne();
      return res.status(400).json({ success: false, message: 'This code is invalid or expired. Request a new code.' });
    }
    if (record.verifiedAt && record.verifiedAt > new Date(Date.now() - PAYMENT_OTP_TTL_MS)) {
      return res.json({ success: true, message: 'Email verified. Confirm the payment to unlock your plan.' });
    }
    if (record.attempts >= MAX_PAYMENT_OTP_ATTEMPTS) {
      await record.deleteOne();
      return res.status(429).json({ success: false, message: 'Too many incorrect attempts. Request a new code.' });
    }

    const suppliedHash = Buffer.from(hashPaymentOtp(otp), 'hex');
    const savedHash = Buffer.from(record.otpHash || '', 'hex');
    if (suppliedHash.length !== savedHash.length || !crypto.timingSafeEqual(suppliedHash, savedHash)) {
      record.attempts += 1;
      await record.save();
      const remaining = MAX_PAYMENT_OTP_ATTEMPTS - record.attempts;
      return res.status(400).json({ success: false, message: remaining ? `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` : 'Too many incorrect attempts. Request a new code.' });
    }

    record.verifiedAt = new Date();
    record.otpHash = undefined;
    await record.save();
    return res.json({ success: true, message: 'Email verified. Confirm the payment to unlock your plan.' });
  } catch (error) { return next(error); }
}

function getPlanTestIds(planId, plan, purchases) {
  const unlocked = new Set(purchases.flatMap((purchase) => purchase.testIds));
  const remainingIds = Array.from({ length: 149 }, (_, index) => String(index + 2).padStart(2, '0')).filter((id) => !unlocked.has(id));
  const testIds = planId === 'complete' ? Array.from({ length: 149 }, (_, index) => String(index + 2).padStart(2, '0')) : remainingIds.slice(0, plan.paperCount);
  if (planId !== 'complete' && testIds.length !== plan.paperCount) return null;
  return testIds;
}

function getActiveAccess(userId) {
  return SatSubscription.find({ studentId: userId, status: 'active', expiresAt: { $gt: new Date() } }).sort({ expiresAt: -1 }).lean();
}

function timingSafeEqualHex(expected, actual) {
  if (!/^[a-f\d]{64}$/i.test(actual || '')) return false;
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(actual, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function razorpayRequest(path, method = 'GET', payload) {
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.description || 'Payment provider request failed.');
  return data;
}

async function getSubscription(req, res, next) {
  try {
    const [purchases, hasCounsellorAccess] = await Promise.all([
      getActiveAccess(req.user.id),
      CounsellorAccess.exists({ studentId: req.user.id, status: 'Redeemed' }),
    ]);
    const unlockedTestIds = [...new Set(purchases.flatMap((purchase) => purchase.testIds))].sort((a, b) => Number(a) - Number(b));
    const expiresAt = purchases.reduce((latest, purchase) => !latest || purchase.expiresAt > latest ? purchase.expiresAt : latest, null);
    const fullAccess = purchases.some((purchase) => purchase.planId === 'complete') || Boolean(hasCounsellorAccess);
    const includesCounselling = purchases.some((purchase) => purchase.includesCounselling || purchase.planId === 'complete');
    return res.json({
      success: true,
      active: fullAccess,
      fullAccess,
      includesCounselling,
      unlockedTestIds,
      expiresAt,
      packs: purchases.map(({ planId, testIds, amount, currency, expiresAt: expiry, createdAt }) => ({ planId, testIds, amount, currency, expiresAt: expiry, purchasedAt: createdAt })),
    });
  } catch (error) { return next(error); }
}

// Create the Razorpay order; email verification is required after authorization and before capture.
async function createOrder(req, res, next) {
  try {
    if (!keyId || !keySecret) return res.status(503).json({ success: false, message: 'Online payments are not configured yet.' });
    const planId = typeof req.body?.planId === 'string' ? req.body.planId : '';
    const plan = PLANS[planId];
    if (!plan) return res.status(400).json({ success: false, message: 'Choose a valid SAT plan.' });

    const existingAccess = await getActiveAccess(req.user.id);
    const testIds = getPlanTestIds(planId, plan, existingAccess);
    if (!testIds) {
      return res.status(400).json({ success: false, message: 'There are not enough locked papers remaining for this plan. Choose complete access instead.' });
    }

    const receipt = `sat_${req.user.id.slice(-8)}_${Date.now()}`.slice(0, 40);
    const order = await razorpayRequest('/orders', 'POST', {
      amount: plan.amount,
      currency: CURRENCY,
      receipt,
      notes: { studentId: req.user.id, product: plan.label, planId, testIds: testIds.join(',') },
    });
    await SatSubscription.create({
      studentId: req.user.id,
      studentEmail: req.user.email,
      productType: 'sat_paper_pack',
      planId,
      includesCounselling: plan.includesCounselling,
      testIds,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      status: 'pending',
    });
    return res.status(201).json({
      success: true,
      keyId,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      planId,
      testIds,
      name: req.user.name,
      email: req.user.email,
    });
  } catch (error) { return next(error); }
}

// Verify email ownership after Razorpay authorization, then capture and activate the purchase.
async function verifyPayment(req, res, next) {
  try {
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
    if (![orderId, paymentId, signature].every((value) => typeof value === 'string' && value.trim())) {
      return res.status(400).json({ success: false, message: 'Payment confirmation details are incomplete.' });
    }
    const purchase = await SatSubscription.findOne({ orderId, studentId: req.user.id });
    if (!purchase) return res.status(404).json({ success: false, message: 'The payment order was not found.' });
    if (purchase.status === 'active' && purchase.paymentId === paymentId) return getSubscription(req, res, next);

    const expected = crypto.createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
    if (!timingSafeEqualHex(expected, signature)) return res.status(400).json({ success: false, message: 'Payment signature could not be verified.' });

    let payment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`);
    if (payment.order_id !== orderId || Number(payment.amount) !== purchase.amount || payment.currency !== purchase.currency) {
      return res.status(400).json({ success: false, message: 'Payment details do not match this SAT pack order.' });
    }
    if (!['authorized', 'captured'].includes(payment.status)) {
      return res.status(402).json({ success: false, message: 'Payment is not authorized yet. Please retry shortly.' });
    }

    const otpProof = await PaymentOtp.findOneAndDelete({
      studentId: req.user.id,
      planId: purchase.planId,
      verifiedAt: { $gt: new Date(Date.now() - PAYMENT_OTP_TTL_MS) },
      expiresAt: { $gt: new Date() },
    });
    if (!otpProof) return res.status(403).json({ success: false, message: 'Verify the code sent to your email before confirming this payment.' });

    if (payment.status === 'authorized') {
      payment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}/capture`, 'POST', { amount: purchase.amount, currency: purchase.currency });
    }
    if (payment.status !== 'captured') return res.status(402).json({ success: false, message: 'Payment is not captured yet. Please retry shortly.' });

    purchase.paymentId = paymentId;
    purchase.status = 'active';
    purchase.expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);
    await purchase.save();
    return getSubscription(req, res, next);
  } catch (error) { return next(error); }
}

async function checkPaperAccess(req, res, next) {
  try {
    const testNumber = Number(req.params.testId);
    if (!Number.isInteger(testNumber) || testNumber < 1 || testNumber > 150) return res.status(400).json({ success: false, message: 'Invalid SAT paper number.' });
    if (testNumber <= 5) return res.json({ success: true, allowed: true });
    const purchases = await SatSubscription.exists({ studentId: req.user.id, status: 'active', expiresAt: { $gt: new Date() }, testIds: String(testNumber).padStart(2, '0') });
    return res.json({ success: true, allowed: Boolean(purchases) });
  } catch (error) { return next(error); }
}

module.exports = { getSubscription, createOrder, verifyPayment, checkPaperAccess, requestPaymentOtp, verifyPaymentOtp };
