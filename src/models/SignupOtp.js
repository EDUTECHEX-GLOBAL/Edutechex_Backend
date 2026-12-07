const mongoose = require('mongoose');

const signupOtpSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  countryCode: { type: String, required: true, trim: true, maxlength: 6 },
  phone: { type: String, required: true, trim: true, maxlength: 20 },
  parentCountryCode: { type: String, required: true, trim: true, maxlength: 6 },
  parentPhone: { type: String, required: true, trim: true, maxlength: 20 },
  gender: { type: String, required: true, enum: ['Female', 'Male', 'Non-binary', 'Prefer not to say'] },
  curriculum: { type: String, required: true, enum: ['CBSE', 'ICSE', 'State Board', 'IB', 'Cambridge/IGCSE', 'Other'] },
  passwordHash: { type: String, required: true },
  otpHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true },
  lastSentAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 },
}, { timestamps: true });

signupOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('SignupOtp', signupOtpSchema);
