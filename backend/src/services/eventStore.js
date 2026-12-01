const { randomUUID } = require('crypto');
const Event = require('../models/Event');
const counters = require('../models/Counter');
const { GENESIS_HASH, computeEventHash } = require('../domain/hash');
const { AppError, ConcurrencyError } = require('../utils/errors');

function toPublic(e) {
  return {
    eventId: e.eventId,
    aggregateId: e.aggregateId,
    version: e.version,
    eventType: e.eventType,
    payload: e.payload,
    timestamp: new Date(e.timestamp).toISOString(),
    recordedAt: e.recordedAt ? new Date(e.recordedAt).toISOString() : null,
    actor: { id: e.actorId, name: e.actorName },
    metadata: e.metadata || {},
    prevHash: e.prevHash,
    hash: e.hash,
  };
}

async function load(aggregateId) {
  return Event.find({ aggregateId }).sort({ version: 1 }).lean();
}

async function findByIdempotencyKey(actorId, key) {
  return Event.findOne({ actorId, 'metadata.idempotencyKey': key }).lean();
}

// Append one event. The caller states which version it believes the aggregate is at;
// a mismatch (or a concurrent insert racing on the unique index) is a 409 conflict.
async function append({ aggregateId, expectedVersion, eventType, payload, actor, timestamp, metadata = {} }) {
  const last = await Event.findOne({ aggregateId }).sort({ version: -1 }).lean();
  const current = last ? last.version : 0;
  if (current !== expectedVersion) throw new ConcurrencyError(expectedVersion, current);

  let ts = timestamp || new Date();
  if (last && ts < last.timestamp) ts = last.timestamp; // keep per-aggregate time monotonic

  const meta = {};
  if (metadata.idempotencyKey) meta.idempotencyKey = metadata.idempotencyKey;
  if (metadata.correlationId) meta.correlationId = metadata.correlationId;

  const draft = {
    eventId: randomUUID(),
    seq: await counters.nextSeq(), // allocated just before the insert to keep the in-flight window small
    aggregateId,
    version: current + 1,
    eventType,
    payload,
    timestamp: ts,
    recordedAt: new Date(),
    actorId: actor.id,
    actorName: actor.name,
    metadata: meta,
    prevHash: last ? last.hash : GENESIS_HASH,
  };
  draft.hash = computeEventHash(draft, draft.prevHash);

  try {
    const doc = await Event.create(draft);
    return doc.toObject();
  } catch (err) {
    if (err.code === 11000 && err.keyPattern) {
      if (err.keyPattern.version) throw new ConcurrencyError(expectedVersion, current + 1);
      if (err.keyPattern['metadata.idempotencyKey']) {
        throw new AppError(409, 'IDEMPOTENCY_CONFLICT', 'An event for this Idempotency-Key already exists');
      }
    }
    throw err;
  }
}

// Re-computes every hash and link in the aggregate's chain.
async function verifyChain(aggregateId) {
  const events = await load(aggregateId);
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.version !== i + 1) return { valid: false, eventsChecked: i, brokenAtVersion: i + 1, reason: 'Missing or reordered event' };
    if (e.prevHash !== prev) return { valid: false, eventsChecked: i, brokenAtVersion: e.version, reason: 'Broken link to previous event' };
    if (e.hash !== computeEventHash(e, prev)) return { valid: false, eventsChecked: i, brokenAtVersion: e.version, reason: 'Event content does not match its hash' };
    prev = e.hash;
  }
  return { valid: true, eventsChecked: events.length, headHash: prev };
}

module.exports = { append, load, verifyChain, toPublic, findByIdempotencyKey };
