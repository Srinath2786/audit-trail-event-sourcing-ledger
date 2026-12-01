const crypto = require('crypto');
const { canonical } = require('./hash');

// Identifies "the same request": a key reused with a different request is rejected.
function fingerprint(request) {
  return crypto.createHash('sha256').update(canonical(request)).digest('hex');
}

// A create with an Idempotency-Key always targets the SAME aggregate id, so even if every
// other safeguard failed, a duplicate create could not produce a second shipment.
function deriveAggregateId(userId, key) {
  const h = crypto.createHash('sha256').update(`${userId}:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

module.exports = { fingerprint, deriveAggregateId };
