const mongoose = require('mongoose');

const satAttemptSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  studentEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
  testId: { type: String, required: true, match: /^\d{2,3}$/ },
  title: { type: String, required: true },
  status: { type: String, enum: ['in_progress', 'completed'], default: 'in_progress', index: true },
  startedAt: { type: Date, default: Date.now, required: true },
  completedAt: { type: Date, default: null },
  readingWritingCorrect: { type: Number, min: 0, max: 54, default: 0 },
  mathCorrect: { type: Number, min: 0, max: 44, default: 0 },
  totalCorrect: { type: Number, min: 0, max: 98, default: 0 },
  readingWritingScore: { type: Number, min: [200, 'readingWritingScore must be at least 200'], max: 800, default: null },
  mathScore: { type: Number, min: [200, 'mathScore must be at least 200'], max: 800, default: null },
  totalScore: { type: Number, min: [400, 'totalScore must be at least 400'], max: 1600, default: null },
}, { timestamps: true });

satAttemptSchema.index({ studentId: 1, startedAt: -1 });
module.exports = mongoose.model('SatAttempt', satAttemptSchema);
