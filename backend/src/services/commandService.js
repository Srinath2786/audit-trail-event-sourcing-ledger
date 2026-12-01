// Command side of CQRS: validate against replayed state, append an event, nudge the projection.
const { randomBytes } = require('crypto');
const eventStore = require('./eventStore');
const projection = require('./projectionService');
const IdempotencyRecord = require('../models/IdempotencyRecord');
const config = require('../config/env');
const { replay, apply, decide } = require('../domain/shipment');
const { fingerprint, deriveAggregateId } = require('../domain/idempotency');
const { AppError, ConcurrencyError } = require('../utils/errors');
const logger = require('../utils/logger');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newContainerId = () => `CONT-${randomBytes(4).toString('hex').toUpperCase()}`;

// The actual command: replay -> check version -> decide -> append -> project.
async function run({ aggregateId, command, expectedVersion, actor, metadata, occurredAt }) {
  const events = await eventStore.load(aggregateId);
  const state = replay(events);
  if (!state && command.type !== 'CREATE_CONTAINER') throw new AppError(404, 'NOT_FOUND', 'Shipment not found');

  const currentVersion = state ? state.version : 0;
  if (currentVersion !== expectedVersion) throw new ConcurrencyError(expectedVersion, currentVersion);

  const payload = command.type === 'CREATE_CONTAINER'
    ? { ...command.payload, containerId: command.payload.containerId || newContainerId() }
    : command.payload;

  const { eventType, payload: eventPayload } = decide(state, { type: command.type, payload });
  const stored = await eventStore.append({
    aggregateId, expectedVersion, eventType, payload: eventPayload, actor, timestamp: occurredAt, metadata,
  });

  // Inline projection keeps reads fresh; if it fails the background worker recovers it.
  projection.projectAggregate(aggregateId).catch((err) => logger.error('Inline projection failed', { aggregateId, message: err.message }));

  return { event: eventStore.toPublic(stored), state: apply(state, stored) };
}

// Atomically claim (user, key). Exactly one concurrent request becomes the owner; the others
// wait for its result. A claim left unfinished past the lock timeout (crash) can be taken over.
async function acquire(actor, key, fp) {
  const deadline = Date.now() + config.idempotencyWaitMs;
  for (;;) {
    try {
      await IdempotencyRecord.create({ userId: actor.id, key, fingerprint: fp, status: 'IN_PROGRESS', lockedAt: new Date() });
      return { owner: true };
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
    const rec = await IdempotencyRecord.findOne({ userId: actor.id, key }).lean();
    if (!rec) continue; // the owner failed and released the claim: try to claim it ourselves
    if (rec.fingerprint !== fp) {
      throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request');
    }
    if (rec.status === 'COMPLETED') return { replay: rec.response };

    if (Date.now() - new Date(rec.lockedAt).getTime() > config.idempotencyLockTimeoutMs) {
      const won = await IdempotencyRecord.findOneAndUpdate(
        { _id: rec._id, status: 'IN_PROGRESS', lockedAt: rec.lockedAt },
        { $set: { lockedAt: new Date() } },
      );
      if (won) return { owner: true, takeover: true };
      continue;
    }
    if (Date.now() >= deadline) {
      throw new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'A request with this Idempotency-Key is still being processed. Retry shortly.');
    }
    await sleep(50);
  }
}

// An abandoned claim may have crashed AFTER the event was appended; the key is stored on the event, so find it.
async function recover(actorId, key) {
  const ev = await eventStore.findByIdempotencyKey(actorId, key);
  if (!ev) return null;
  const events = (await eventStore.load(ev.aggregateId)).filter((e) => e.version <= ev.version);
  return { event: eventStore.toPublic(ev), state: replay(events) };
}

async function complete(actorId, key, response) {
  await IdempotencyRecord.updateOne({ userId: actorId, key }, { $set: { status: 'COMPLETED', response } });
}

async function execute({ aggregateId, command, expectedVersion, actor, idempotencyKey, correlationId, occurredAt }) {
  const metadata = { idempotencyKey, correlationId };
  if (!idempotencyKey) return run({ aggregateId, command, expectedVersion, actor, metadata, occurredAt });

  const isCreate = command.type === 'CREATE_CONTAINER';
  const target = isCreate ? deriveAggregateId(actor.id, idempotencyKey) : aggregateId;
  const fp = fingerprint({ type: command.type, aggregateId: isCreate ? null : aggregateId, expectedVersion, payload: command.payload });

  const claim = await acquire(actor, idempotencyKey, fp);
  if (claim.replay) return { ...claim.replay, replayed: true };

  let result;
  try {
    if (claim.takeover) {
      const recovered = await recover(actor.id, idempotencyKey);
      if (recovered) {
        await complete(actor.id, idempotencyKey, recovered);
        return { ...recovered, replayed: true };
      }
    }
    result = await run({ aggregateId: target, command, expectedVersion, actor, metadata, occurredAt });
  } catch (err) {
    // Known application errors mean nothing was appended, so the key can be used again.
    // Unexpected errors are ambiguous (the write may have landed), so the claim is kept and recovered later.
    if (err instanceof AppError) await IdempotencyRecord.deleteOne({ userId: actor.id, key: idempotencyKey }).catch(() => {});
    throw err;
  }
  await complete(actor.id, idempotencyKey, result).catch((err) => logger.error('Could not store idempotent response', { message: err.message }));
  return result;
}

module.exports = { execute };
