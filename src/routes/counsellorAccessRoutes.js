const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const requireStudent = require('../middleware/requireStudent');
const User = require('../models/User');
const {
  requestCounsellorAccess,
  verifyCounsellorAccessCode,
  getCounsellorAccessStatus,
  verifyRateLimit,
} = require('../controllers/counsellorAccessController');

async function optionalStudent(req, _res, next) {
  try {
    const authorization = req.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!token) return next();
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!mongoose.isValidObjectId(payload.sub)) return next();
    const user = await User.findById(payload.sub).select('email name emailVerified');
    if (user && user.emailVerified) {
      req.user = { id: user.id, email: user.email, name: user.name };
    }
  } catch (_) {}
  return next();
}

const router = express.Router();

router.post('/request', optionalStudent, requestCounsellorAccess);
router.post('/verify', optionalStudent, verifyRateLimit, verifyCounsellorAccessCode);
router.get('/status', requireStudent, getCounsellorAccessStatus);

module.exports = router;
