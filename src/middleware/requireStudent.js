const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');

async function requireStudent(req, res, next) {
  try {
    const authorization = req.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!token) return res.status(401).json({ success: false, message: 'Please sign in to save mock exam results.' });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (!mongoose.isValidObjectId(payload.sub)) return res.status(401).json({ success: false, message: 'Your sign-in session is invalid.' });
    const user = await User.findById(payload.sub).select('email name emailVerified');
    if (!user || !user.emailVerified) return res.status(401).json({ success: false, message: 'Please sign in with a verified account.' });
    req.user = { id: user.id, email: user.email, name: user.name };
    return next();
  } catch (_) { return res.status(401).json({ success: false, message: 'Your sign-in session has expired. Please sign in again.' }); }
}

module.exports = requireStudent;
