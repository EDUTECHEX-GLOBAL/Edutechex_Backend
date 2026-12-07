const mongoose = require('mongoose');

const paymentOtpSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  planId: { type: String, enum: ['papers_10', 'papers_100', 'complete'], required: true },
  otpHash: { type: String, select: false },
  expiresAt: { type: Date, required: true },
  lastSentAt: { type: Date, required: true },
  attempts: { type: Number, default: 0 },
  verifiedAt: { type: Date, default: null },
}, { timestamps: true });

paymentOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('PaymentOtp', paymentOtpSchema);
