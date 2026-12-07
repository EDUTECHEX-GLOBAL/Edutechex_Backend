const mongoose = require('mongoose');

const googleCalendarCredentialSchema = new mongoose.Schema({
  key: { type: String, unique: true, default: 'shared' },
  encryptedRefreshToken: { type: String, required: true },
  iv: { type: String, required: true },
  authTag: { type: String, required: true },
  connectedBy: { type: String, trim: true, lowercase: true },
  connectedAt: { type: Date },
}, { timestamps: true });

module.exports = mongoose.model('GoogleCalendarCredential', googleCalendarCredentialSchema);
