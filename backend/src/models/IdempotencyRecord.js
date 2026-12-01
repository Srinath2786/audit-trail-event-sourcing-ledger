const mongoose = require('mongoose');

// A claim on (user, key). Inserted BEFORE the command runs, so concurrent duplicates cannot both proceed.
const schema = new mongoose.Schema({
  userId: { type: String, required: true },
  key: { type: String, required: true },
  fingerprint: { type: String, required: true },
  status: { type: String, enum: ['IN_PROGRESS', 'COMPLETED'], default: 'IN_PROGRESS' },
  lockedAt: { type: Date, required: true },
  response: mongoose.Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 },
}, { versionKey: false, collection: 'idempotency_records' });

schema.index({ userId: 1, key: 1 }, { unique: true });

module.exports = mongoose.model('IdempotencyRecord', schema);
