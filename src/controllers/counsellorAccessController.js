const crypto = require('crypto');
const mongoose = require('mongoose');
const Counsellor = require('../models/Counsellor');
const CounsellorAccess = require('../models/CounsellorAccess');
const User = require('../models/User');
const { sendCounsellorAccessRequestEmail } = require('../services/emailService');

function hashAccessCode(code) {
  return crypto.createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');
}

function getExpiryDate() {
  const hours = Number(process.env.COUNSELLOR_ACCESS_CODE_EXPIRY_HOURS) || 72;
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

// Lightweight in-memory rate limiter for code verification
const verifyAttempts = new Map();
function verifyRateLimit(req, res, next) {
  const key = req.user?.id || req.ip;
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const maxAttempts = 10;
  const entry = verifyAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    verifyAttempts.set(key, { count: 1, resetAt: now + windowMs });
    return next();
  }
  if (entry.count >= maxAttempts) {
    return res.status(429).json({
      success: false,
      message: 'Too many verification attempts. Please wait 15 minutes and try again.',
    });
  }
  entry.count += 1;
  return next();
}

async function listCounsellors(_req, res, next) {
  try {
    const counsellors = await Counsellor.find({ isActive: true }).sort({ name: 1 }).select('name').lean();
    return res.json({
      success: true,
      counsellors: counsellors.map((c) => ({ id: c._id, name: c.name })),
    });
  } catch (error) {
    return next(error);
  }
}

async function requestCounsellorAccess(req, res, next) {
  try {
    const { counsellorId, email } = req.body || {};
    if (!mongoose.isValidObjectId(counsellorId)) {
      return res.status(400).json({ success: false, message: 'Please select a valid counsellor.' });
    }

    let student = null;
    if (req.user?.id) {
      student = await User.findById(req.user.id).select(
        'name email countryCode phone parentCountryCode parentPhone gender curriculum emailVerified'
      );
    } else {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      if (!normalizedEmail) {
        return res.status(400).json({ success: false, message: 'Please enter your registered email address above.' });
      }
      student = await User.findOne({ email: normalizedEmail, emailVerified: true }).select(
        'name email countryCode phone parentCountryCode parentPhone gender curriculum emailVerified'
      );
    }
    if (!student) {
      return res.status(404).json({ success: false, message: 'No verified student account found for this email.' });
    }
    const studentId = student._id;

    const counsellor = await Counsellor.findOne({ _id: counsellorId, isActive: true });
    if (!counsellor) {
      return res.status(404).json({ success: false, message: 'Selected counsellor is not available.' });
    }

    const alreadyRedeemed = await CounsellorAccess.exists({ studentId, status: 'Redeemed' });
    if (alreadyRedeemed) {
      return res.status(409).json({
        success: false,
        message: 'Your account already has active counsellor-approved SAT access.',
      });
    }

    const activePending = await CounsellorAccess.findOne({
      studentId,
      status: { $in: ['Pending', 'Approved'] },
      expiresAt: { $gt: new Date() },
    });
    if (activePending) {
      return res.status(409).json({
        success: false,
        message: 'You already have an active counsellor access request. Please enter the code shared by your counsellor.',
      });
    }

    const rawCode = crypto.randomBytes(6).toString('hex').toUpperCase();
    const accessCodeHash = hashAccessCode(rawCode);
    const expiresAt = getExpiryDate();

    const accessRequest = await CounsellorAccess.create({
      studentId: student._id,
      studentEmail: student.email,
      counsellorId: counsellor._id,
      status: 'Pending',
      accessCodeHash,
      expiresAt,
    });

    try {
      await sendCounsellorAccessRequestEmail({
        counsellorEmail: counsellor.email,
        counsellorName: counsellor.name,
        student,
        requestDate: accessRequest.createdAt,
        accessCode: rawCode,
        expiresAt,
      });
    } catch (emailError) {
      await CounsellorAccess.deleteOne({ _id: accessRequest._id });
      console.error('Counsellor access request email failed:', emailError.code || emailError.message);
      return res.status(500).json({
        success: false,
        message: 'We could not send your request email right now. Please try again shortly.',
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Your free SAT access request has been submitted successfully. Your selected counsellor will review your details and share an access code with you.',
      request: {
        id: accessRequest._id,
        counsellorId: counsellor._id,
        counsellorName: counsellor.name,
        status: accessRequest.status,
        expiresAt: accessRequest.expiresAt,
        createdAt: accessRequest.createdAt,
      },
    });
  } catch (error) {
    return next(error);
  }
}

async function verifyCounsellorAccessCode(req, res, next) {
  try {
    const rawCode = String(req.body?.accessCode || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, message: 'Please enter your access code.' });
    }

    const accessCodeHash = hashAccessCode(rawCode);
    const record = await CounsellorAccess.findOne({ accessCodeHash });
    if (!record) {
      return res.status(400).json({ success: false, message: 'Invalid access code.' });
    }

    let studentId = req.user?.id;
    if (!studentId) {
      const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
      if (!normalizedEmail) {
        return res.status(400).json({ success: false, message: 'Please enter your registered email address above.' });
      }
      const student = await User.findOne({ email: normalizedEmail, emailVerified: true }).select('_id');
      if (!student) {
        return res.status(404).json({ success: false, message: 'No verified student account found for this email.' });
      }
      studentId = student.id;
    }

    if (record.studentId.toString() !== studentId) {
      return res.status(403).json({ success: false, message: 'This access code does not belong to your account.' });
    }

    if (record.status === 'Redeemed') {
      return res.status(400).json({ success: false, message: 'Access code already used.' });
    }

    if (record.status === 'Expired' || record.expiresAt <= new Date()) {
      if (record.status !== 'Expired') {
        await CounsellorAccess.updateOne({ _id: record._id }, { $set: { status: 'Expired' } });
      }
      return res.status(400).json({ success: false, message: 'Access code expired.' });
    }

    const redeemed = await CounsellorAccess.findOneAndUpdate(
      {
        _id: record._id,
        studentId,
        status: { $in: ['Pending', 'Approved'] },
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          status: 'Redeemed',
          redeemedAt: new Date(),
          approvedAt: record.approvedAt || new Date(),
        },
      },
      { new: true }
    );

    if (!redeemed) {
      return res.status(400).json({ success: false, message: 'Access code already used.' });
    }

    return res.json({
      success: true,
      message: 'Congratulations! Your counsellor has approved your free SAT access. You can now access all SAT mock test papers.',
      hasCounsellorAccess: true,
    });
  } catch (error) {
    return next(error);
  }
}

async function getCounsellorAccessStatus(req, res, next) {
  try {
    const redeemed = await CounsellorAccess.findOne({
      studentId: req.user.id,
      status: 'Redeemed',
    })
      .populate('counsellorId', 'name')
      .lean();

    if (redeemed) {
      return res.json({
        success: true,
        hasCounsellorAccess: true,
        latestRequest: {
          id: redeemed._id,
          counsellorName: redeemed.counsellorId?.name || 'EduTechEx Counsellor',
          status: redeemed.status,
          redeemedAt: redeemed.redeemedAt,
          createdAt: redeemed.createdAt,
        },
      });
    }

    const latest = await CounsellorAccess.findOne({ studentId: req.user.id })
      .sort({ createdAt: -1 })
      .populate('counsellorId', 'name')
      .lean();

    return res.json({
      success: true,
      hasCounsellorAccess: false,
      latestRequest: latest
        ? {
            id: latest._id,
            counsellorName: latest.counsellorId?.name || 'EduTechEx Counsellor',
            status: latest.expiresAt <= new Date() && latest.status === 'Pending' ? 'Expired' : latest.status,
            expiresAt: latest.expiresAt,
            createdAt: latest.createdAt,
          }
        : null,
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  listCounsellors,
  requestCounsellorAccess,
  verifyCounsellorAccessCode,
  getCounsellorAccessStatus,
  verifyRateLimit,
};
