// The event store: append-only. Application code can only INSERT.
const mongoose = require('mongoose');
const { EVENT_TYPES } = require('../domain/shipment');

const schema = new mongoose.Schema({
  eventId: { type: String, required: true, unique: true },
  seq: { type: Number, required: true, unique: true },
  aggregateId: { type: String, required: true },
  version: { type: Number, required: true, min: 1 },
  eventType: { type: String, required: true, enum: Object.values(EVENT_TYPES) },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  timestamp: { type: Date, required: true },   // when it happened (business time)
  recordedAt: { type: Date, required: true },  // when the server stored it
  actorId: { type: String, required: true },
  actorName: { type: String },
  metadata: {
    idempotencyKey: { type: String },
    correlationId: { type: String },
  },
  prevHash: { type: String, required: true },
  hash: { type: String, required: true },
}, { minimize: false, versionKey: false, collection: 'events' });

// Optimistic concurrency: two events can never share a version of the same aggregate.
schema.index({ aggregateId: 1, version: 1 }, { unique: true });
// DB-level backstop for idempotency: one event per (actor, key), whatever the application does.
schema.index(
  { actorId: 1, 'metadata.idempotencyKey': 1 },
  { unique: true, partialFilterExpression: { 'metadata.idempotencyKey': { $exists: true } } },
);
schema.index({ timestamp: 1 });
schema.index({ eventType: 1, timestamp: 1 });

const BLOCKED = ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace',
  'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'];
const deny = function deny(next) { next(new Error('The event store is append-only: events cannot be modified or deleted')); };
schema.pre(BLOCKED, deny);
schema.pre('deleteOne', { document: true, query: false }, deny);
schema.pre('save', function onSave(next) {
  if (!this.isNew) return next(new Error('The event store is append-only: events cannot be modified'));
  return next();
});

module.exports = mongoose.model('Event', schema);
