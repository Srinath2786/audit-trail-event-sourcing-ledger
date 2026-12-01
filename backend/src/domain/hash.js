// Hash chaining makes the event history tamper-EVIDENT: changing any past event
// breaks its hash and every link after it, and verifyChain() (eventStore) detects that.
const crypto = require('crypto');

const GENESIS_HASH = '0'.repeat(64);
const HASH_SCHEMA_VERSION = 2;

function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort()
    .map((k) => JSON.stringify(k) + ':' + canonical(v[k]))
    .join(',') + '}';
}

const iso = (d) => new Date(d).toISOString();

// Every field that is stored on an event and means something is part of the hash,
// including who did it (actorId, actorName), when (timestamp, recordedAt),
// the event's identity (eventId, seq) and its metadata (idempotency key, correlation id).
function computeEventHash(e, prevHash) {
  const body = canonical({
    v: HASH_SCHEMA_VERSION,
    eventId: e.eventId,
    seq: e.seq,
    aggregateId: e.aggregateId,
    version: e.version,
    eventType: e.eventType,
    payload: e.payload ?? {},
    timestamp: iso(e.timestamp),
    recordedAt: iso(e.recordedAt),
    actorId: e.actorId,
    actorName: e.actorName ?? null,
    metadata: e.metadata ?? {},
    prevHash,
  });
  return crypto.createHash('sha256').update(body).digest('hex');
}

module.exports = { GENESIS_HASH, HASH_SCHEMA_VERSION, computeEventHash, canonical };
