const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const SignupOtp = require('../models/SignupOtp');
const { sendSignupOtp, sendSignupNotification } = require('../services/emailService');

const allowedGenders = ['Female', 'Male', 'Non-binary', 'Prefer not to say'];
const allowedCurricula = ['CBSE', 'ICSE', 'State Board', 'IB', 'Cambridge/IGCSE', 'Other'];
const OTP_TTL_MS = 10 * 60 * 1000;
const RESEND_WAIT_MS = 15 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function createOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

function hashOtp(otp) {
  return crypto.createHash('sha256').update(otp).digest('hex');
}

function createToken(user) {
  return jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '1d' });
}

function validateSignup(data) {
  const { name, email, countryCode, phone, parentCountryCode, parentPhone, gender, curriculum, password } = data;
  if (![name, email, countryCode, phone, parentCountryCode, parentPhone, gender, curriculum, password].every((value) => typeof value === 'string' && value.trim())) {
    return 'Please complete all required fields.';
  }
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) return 'Enter a valid email address.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!allowedGenders.includes(gender) || !allowedCurricula.includes(curriculum)) return 'Select a valid gender and curriculum.';
  if (!/^\+\d{1,5}$/.test(countryCode.trim()) || !/^[\d\s()-]{7,20}$/.test(phone.trim())) return 'Enter a valid phone number and country code.';
  if (!/^\+\d{1,5}$/.test(parentCountryCode.trim()) || !/^[\d\s()-]{7,20}$/.test(parentPhone.trim())) return 'Enter a valid parent phone number and country code.';
  return null;
}

async function emailCodeOrFail({ email, name, otp }) {
  try {
    await sendSignupOtp({ email, name, otp });
    return true;
  } catch (error) {
    console.error('Signup verification email could not be sent:', error.code || error.message);
    await SignupOtp.deleteOne({ email });
    return false;
  }
}

async function signup(req, res, next) {
  try {
    const data = req.body || {};
    const validationError = validateSignup(data);
    if (validationError) return res.status(400).json({ message: validationError });

    const email = data.email.trim().toLowerCase();
    const existingUser = await User.findOne({ email }).lean();
    if (existingUser) return res.status(409).json({ message: 'An account with this email already exists. Please log in.' });

    const otp = createOtp();
    const now = new Date();
    const pendingSignup = {
      name: data.name.trim(),
      email,
      countryCode: data.countryCode.trim(),
      phone: data.phone.trim(),
      parentCountryCode: data.parentCountryCode.trim(),
      parentPhone: data.parentPhone.trim(),
      gender: data.gender,
      curriculum: data.curriculum,
      passwordHash: await bcrypt.hash(data.password, 12),
      otpHash: hashOtp(otp),
      expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      lastSentAt: now,
      attempts: 0,
    };

    await SignupOtp.findOneAndUpdate({ email }, { $set: pendingSignup }, { upsert: true, new: true, runValidators: true });
    const delivered = await emailCodeOrFail({ email, name: pendingSignup.name, otp });
    if (!delivered) return res.status(502).json({ message: 'We could not send the verification email. Check the email address and try again.' });
    try {
      await sendSignupNotification({ name: pendingSignup.name, email, countryCode: pendingSignup.countryCode, phone: pendingSignup.phone, parentCountryCode: pendingSignup.parentCountryCode, parentPhone: pendingSignup.parentPhone, gender: pendingSignup.gender, curriculum: pendingSignup.curriculum });
    } catch (emailError) {
      console.error('Admin signup notification could not be sent:', emailError.code || emailError.message);
    }
    return res.status(200).json({ message: 'Verification code sent to your email.', email });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'An account with this email already exists. Please log in.' });
    if (error.name === 'ValidationError') return res.status(400).json({ message: 'Please check the submitted details.' });
    return next(error);
  }
}

async function verifyOtp(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    if (!email || !/^\d{6}$/.test(otp)) return res.status(400).json({ message: 'Enter the six-digit code from your email.' });

    const pending = await SignupOtp.findOne({ email }).select('+otpHash');
    if (!pending || pending.expiresAt <= new Date()) {
      if (pending) await pending.deleteOne();
      return res.status(400).json({ message: 'This code has expired. Request a new verification code.' });
    }
    if (pending.attempts >= MAX_OTP_ATTEMPTS) {
      await pending.deleteOne();
      return res.status(429).json({ message: 'Too many incorrect attempts. Start signup again to get a new code.' });
    }

    const providedHash = Buffer.from(hashOtp(otp), 'hex');
    const savedHash = Buffer.from(pending.otpHash, 'hex');
    if (providedHash.length !== savedHash.length || !crypto.timingSafeEqual(providedHash, savedHash)) {
      pending.attempts += 1;
      await pending.save();
      const remaining = MAX_OTP_ATTEMPTS - pending.attempts;
      return res.status(400).json({ message: remaining > 0 ? `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.` : 'Too many incorrect attempts. Start signup again to get a new code.' });
    }

    const user = await User.create({
      name: pending.name,
      email: pending.email,
      countryCode: pending.countryCode,
      phone: pending.phone,
      parentCountryCode: pending.parentCountryCode,
      parentPhone: pending.parentPhone,
      gender: pending.gender,
      curriculum: pending.curriculum,
      passwordHash: pending.passwordHash,
      emailVerified: true,
    });
    await pending.deleteOne();
    return res.status(201).json({
      message: 'Email verified. Your account has been created.',
      token: createToken(user),
      user: { id: user.id, name: user.name, email: user.email, countryCode: user.countryCode, phone: user.phone, parentCountryCode: user.parentCountryCode, parentPhone: user.parentPhone, gender: user.gender, curriculum: user.curriculum },
    });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'An account with this email already exists. Please log in.' });
    return next(error);
  }
}

async function resendOtp(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) return res.status(400).json({ message: 'Email address is required.' });
    const pending = await SignupOtp.findOne({ email });
    if (!pending) return res.status(404).json({ message: 'Signup details were not found. Please submit the form again.' });
    const waitMs = RESEND_WAIT_MS - (Date.now() - pending.lastSentAt.getTime());
    if (waitMs > 0) return res.status(429).json({ message: `Please wait ${Math.ceil(waitMs / 1000)} seconds before requesting another code.` });

    const otp = createOtp();
    pending.otpHash = hashOtp(otp);
    pending.expiresAt = new Date(Date.now() + OTP_TTL_MS);
    pending.lastSentAt = new Date();
    pending.attempts = 0;
    await pending.save();
    const delivered = await emailCodeOrFail({ email, name: pending.name, otp });
    if (!delivered) return res.status(502).json({ message: 'We could not send the verification email. Try again shortly.' });
    return res.json({ message: 'A new verification code has been sent.' });
  } catch (error) {
    return next(error);
  }
}

async function login(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) return res.status(400).json({ message: 'Enter your email and password.' });

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ message: 'Email or password is incorrect.' });
    }
    if (!user.emailVerified) {
      return res.status(403).json({ message: 'Verify your email before logging in.' });
    }

    return res.json({
      message: 'Login successful.',
      token: createToken(user),
      user: { id: user.id, name: user.name, email: user.email, countryCode: user.countryCode, phone: user.phone, gender: user.gender, curriculum: user.curriculum },
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { signup, verifyOtp, resendOtp, login };


