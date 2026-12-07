const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  studentEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
  productType: { type: String, enum: ['sat_paper_pack'], default: 'sat_paper_pack', required: true },
  planId: { type: String, enum: ['papers_10', 'papers_100', 'complete'], default: 'papers_10' },
  includesCounselling: { type: Boolean, default: false },
  testIds: { type: [String], required: true, validate: (ids) => Array.isArray(ids) && ids.length > 0 },
  orderId: { type: String, required: true, unique: true, index: true },
  paymentId: { type: String, unique: true, sparse: true },
  amount: { type: Number, required: true, min: 1 },
  currency: { type: String, default: 'INR', enum: ['INR', 'USD'] },
  status: { type: String, enum: ['pending', 'active', 'failed'], default: 'pending', index: true },
  expiresAt: { type: Date, default: null },
}, { timestamps: true });

subscriptionSchema.index({ studentId: 1, status: 1, expiresAt: 1 });
module.exports = mongoose.model('SatSubscription', subscriptionSchema);

