const mongoose = require('mongoose');

module.exports = mongoose.model('ProjectionCheckpoint', new mongoose.Schema({
  _id: String,
  lastSeq: { type: Number, default: 0 },
  gapSeq: { type: Number, default: null },
  gapSince: { type: Date, default: null },
  lastError: String,
  lastErrorAt: Date,
  updatedAt: Date,
}, { versionKey: false, collection: 'projection_checkpoints' }));
