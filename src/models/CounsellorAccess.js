const mongoose = require('mongoose');

const counsellorAccessSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  studentEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  counsellorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Counsellor', required: true, index: true },
  status: {
    type: String,
    required: true,
    enum: ['Pending', 'Approved', 'Redeemed', 'Declined', 'Expired'],
    default: 'Pending',
    index: true,
  },
  accessCodeHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true, index: true },
  approvedAt: { type: Date },
  redeemedAt: { type: Date },
}, { timestamps: true });

counsellorAccessSchema.index({ studentId: 1, status: 1 });

module.exports = mongoose.model('CounsellorAccess', counsellorAccessSchema);
