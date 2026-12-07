const mongoose = require('mongoose');

const counsellingSchema = new mongoose.Schema(
  {
    counselorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // optional: single shared counsellor for now
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    studentEmail: { type: String, trim: true, lowercase: true },
    mockTestId: { type: String, trim: true }, // "01", "02", ...
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    status: { type: String, enum: ['available', 'booked', 'completed', 'canceled'], default: 'available' },
    counsellingType: { type: String, enum: ['free', 'paid'], default: 'free' },
    amount: { type: Number, default: 0 },
    paymentStatus: { type: String, enum: ['not_required', 'pending', 'paid'], default: 'not_required' },
    meetLink: { type: String },
    googleEventId: { type: String },
  },
  { timestamps: true }
);

// Race-condition guard: two students can never hold the same start time at once.
// (Add counselorId to this index if you later support several counsellors.)
counsellingSchema.index(
  { startTime: 1 },
  { unique: true, partialFilterExpression: { status: 'booked' } }
);

module.exports = mongoose.model('Counselling', counsellingSchema);