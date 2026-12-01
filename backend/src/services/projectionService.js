
const Event = require('../models/Event');
const ReadModel = require('../models/ShipmentReadModel');
const Checkpoint = require('../models/ProjectionCheckpoint');
const eventStore = require('./eventStore');
const config = require('../config/env');
const { replay } = require('../domain/shipment');
const { advanceWatermark } = require('../domain/watermark');
const logger = require('../utils/logger');

const CHECKPOINT_ID = 'shipment_read_model';
const BATCH_SIZE = 500;

let workerTimer = null;
let workerRunning = false;

async function projectAggregate(aggregateId) {
  const events = await eventStore.load(aggregateId);

  if (!events.length) {
    return false;
  }

  const state = replay(events);

  const updated = await ReadModel.findOneAndUpdate(
    { aggregateId, version: { $lt: state.version } },
    { $set: state },
    { new: true, upsert: false }
  );

  if (updated) {
    return true;
  }

  const existing = await ReadModel.findOne({ aggregateId }).lean();

  if (existing) {
    return false;
  }

  try {
    await ReadModel.create(state);
    return true;
  } catch (err) {
    if (err.code !== 11000) {
      throw err;
    }

    const retry = await ReadModel.findOneAndUpdate(
      { aggregateId, version: { $lt: state.version } },
      { $set: state },
      { new: true, upsert: false }
    );

    return !!retry;
  }
}

async function saveCheckpoint(fields) {
  return Checkpoint.findOneAndUpdate(
    { _id: CHECKPOINT_ID },
    { $set: { ...fields, updatedAt: new Date() } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
}

async function checkConsistency() {
  const aggregateIds = await Event.distinct('aggregateId');
  const outOfSync = [];

  for (const aggregateId of aggregateIds) {
    const events = await eventStore.load(aggregateId);
    const readModel = await ReadModel.findOne({ aggregateId }).lean();

    const latestVersion = events.length
      ? events[events.length - 1].version
      : 0;

    if (!readModel || readModel.version !== latestVersion) {
      outOfSync.push({
        aggregateId,
        expectedVersion: latestVersion,
        actualVersion: readModel ? readModel.version : 0,
      });
    }
  }

  return {
    checked: aggregateIds.length,
    outOfSync,
    consistent: outOfSync.length === 0,
  };
}

async function reconcile() {
  const result = await checkConsistency();
  let repaired = 0;

  for (const item of result.outOfSync) {
    const success = await projectAggregate(item.aggregateId);

    if (success) {
      repaired++;
    }
  }

  return {
    ...result,
    repaired,
  };
}

async function tick({
  now = Date.now(),
  reconcile: doReconcile = false,
} = {}) {
  const checkpoint = await Checkpoint.findById(CHECKPOINT_ID).lean();

  const lastSeq = checkpoint ? checkpoint.lastSeq : 0;

  const gap = checkpoint && checkpoint.gapSeq
    ? {
        seq: checkpoint.gapSeq,
        since: new Date(checkpoint.gapSince).getTime(),
      }
    : null;

  const events = await Event.find({ seq: { $gt: lastSeq } })
    .sort({ seq: 1 })
    .limit(BATCH_SIZE)
    .lean();

  const projectedSeqs = [];
  const processedAggregates = new Set();

  try {
    for (const event of events) {
      if (!processedAggregates.has(event.aggregateId)) {
        await projectAggregate(event.aggregateId);
        processedAggregates.add(event.aggregateId);
      }

      projectedSeqs.push(event.seq);
    }
  } catch (err) {
    await saveCheckpoint({
      lastSeq,
      lastError: err.message,
      lastErrorAt: new Date(now),
    });

    return {
      lastSeq,
      processed: projectedSeqs.length,
      skipped: [],
      skippedRanges: [],
      gap,
      repaired: 0,
      error: err.message,
    };
  }

  const result = advanceWatermark({
    lastSeq,
    seqs: projectedSeqs,
    gap,
    now,
    timeoutMs: config.seqGapTimeoutMs,
  });

  let repaired = 0;

  if (doReconcile) {
    const reconciliation = await reconcile();
    repaired = reconciliation.repaired;
  }

  await saveCheckpoint({
    lastSeq: result.watermark,
    gapSeq: result.gap ? result.gap.seq : null,
    gapSince: result.gap ? new Date(result.gap.since) : null,
    lastError: null,
    lastErrorAt: null,
  });

  return {
    lastSeq: result.watermark,
    processed: projectedSeqs.length,
    skipped: result.skipped,
    skippedRanges: result.skipped,
    gap: result.gap,
    repaired,
    error: null,
  };
}

async function rebuildAll() {
  const aggregateIds = await Event.distinct('aggregateId');
  let rebuilt = 0;

  for (const aggregateId of aggregateIds) {
    const result = await projectAggregate(aggregateId);

    if (result) {
      rebuilt++;
    }
  }

  return {
    total: aggregateIds.length,
    rebuilt,
  };
}

async function status() {
  const checkpoint = await Checkpoint.findById(CHECKPOINT_ID).lean();

  const [eventCount, shipmentCount] = await Promise.all([
    Event.countDocuments(),
    ReadModel.countDocuments(),
  ]);

  return {
    checkpoint: checkpoint || { lastSeq: 0 },
    eventCount,
    shipmentCount,
    workerRunning: !!workerTimer,
  };
}

function startWorker(intervalMs = config.projectionIntervalMs) {
  if (workerTimer) {
    return;
  }

  workerTimer = setInterval(async () => {
    if (workerRunning) {
      return;
    }

    workerRunning = true;

    try {
      await tick();
    } catch (err) {
      logger.error('Projection worker failed', {
        message: err.message,
      });
    } finally {
      workerRunning = false;
    }
  }, intervalMs);

  if (typeof workerTimer.unref === 'function') {
    workerTimer.unref();
  }
}

function stopWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}

module.exports = {
  projectAggregate,
  tick,
  reconcile,
  startWorker,
  stopWorker,
  rebuildAll,
  checkConsistency,
  status,
};
