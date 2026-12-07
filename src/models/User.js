const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  countryCode: { type: String, required: true, trim: true, maxlength: 6 },
  phone: { type: String, required: true, trim: true, maxlength: 20 },
  parentCountryCode: { type: String, trim: true, maxlength: 6 },
  parentPhone: { type: String, trim: true, maxlength: 20 },
  gender: { type: String, required: true, enum: ['Female', 'Male', 'Non-binary', 'Prefer not to say'] },
  curriculum: { type: String, required: true, enum: ['CBSE', 'ICSE', 'State Board', 'IB', 'Cambridge/IGCSE', 'Other'] },
  passwordHash: { type: String, required: true, select: false },
  emailVerified: { type: Boolean, default: false },
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
