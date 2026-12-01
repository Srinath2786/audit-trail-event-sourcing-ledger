// Query side of CQRS: reads from read models or replays events. Never writes.
const Event = require('../models/Event');
const ReadModel = require('../models/ShipmentReadModel');
const eventStore = require('./eventStore');
const { replay, apply, EVENT_TYPES } = require('../domain/shipment');
const { AppError } = require('../utils/errors');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function listShipments({ q, status, from, to, page, limit, sort, order }) {
  const filter = {};
  if (status) filter.status = status;
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = ['containerId', 'description', 'origin', 'destination', 'currentLocation'].map((f) => ({ [f]: rx }));
  }
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lte = to;
  }
  const [items, total] = await Promise.all([
    ReadModel.find(filter).select('-_id -__v').sort({ [sort]: order === 'asc' ? 1 : -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ReadModel.countDocuments(filter),
  ]);
  return { items, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) };
}

async function getShipment(aggregateId) {
  const doc = await ReadModel.findOne({ aggregateId }).select('-_id -__v').lean();
  if (doc) return doc;
  // Read model may lag behind a brand-new event; fall back to replay before giving up.
  const events = await eventStore.load(aggregateId);
  if (!events.length) throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  return replay(events);
}

async function getTimeline(aggregateId) {
  const events = await eventStore.load(aggregateId);
  if (!events.length) throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  return events.map(eventStore.toPublic);
}

// Historical reconstruction: replay ONLY the events up to `at` (time) and/or `version`.
async function getStateAt(aggregateId, { at, version }) {
  const events = await eventStore.load(aggregateId);
  if (!events.length) throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  const applied = events.filter((e) => (!at || e.timestamp <= at) && (!version || e.version <= version));
  return {
    at: at ? at.toISOString() : null,
    asOfVersion: applied.length ? applied[applied.length - 1].version : 0,
    eventsApplied: applied.length,
    totalEvents: events.length,
    state: replay(applied),
  };
}

// State after every event, so the UI time-travel slider can scrub without extra calls.
async function getHistory(aggregateId) {
  const events = await eventStore.load(aggregateId);
  if (!events.length) throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  let state = null;
  return events.map((e) => {
    state = apply(state, e);
    return { version: e.version, timestamp: new Date(e.timestamp).toISOString(), eventType: e.eventType, state };
  });
}

async function getTemperatures(aggregateId) {
  const events = await eventStore.load(aggregateId);
  if (!events.length) throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  const created = events[0].payload;
  const readings = events
    .filter((e) => [EVENT_TYPES.TEMPERATURE_RECORDED, EVENT_TYPES.TEMPERATURE_SPIKE].includes(e.eventType))
    .map((e) => ({
      version: e.version,
      timestamp: new Date(e.timestamp).toISOString(),
      temperature: e.payload.temperature,
      sensorId: e.payload.sensorId || null,
      spike: e.eventType === EVENT_TYPES.TEMPERATURE_SPIKE,
      breach: e.payload.breach || null,
    }));
  const values = readings.map((r) => r.temperature);
  return {
    thresholds: { min: created.minTemp, max: created.maxTemp },
    readings,
    stats: values.length ? {
      count: values.length,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100,
      spikes: readings.filter((r) => r.spike).length,
    } : null,
  };
}

async function analyticsSummary(days = 14) {
  const since = new Date(Date.now() - days * 864e5);
  since.setUTCHours(0, 0, 0, 0);
  const [statusAgg, spikes, perDay, byType, recent, total] = await Promise.all([
    ReadModel.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ReadModel.aggregate([{ $group: { _id: null, shipments: { $sum: { $cond: [{ $gt: ['$spikeCount', 0] }, 1, 0] } }, total: { $sum: '$spikeCount' } } }]),
    Event.aggregate([
      { $match: { timestamp: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp' } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Event.aggregate([{ $group: { _id: '$eventType', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Event.find().sort({ seq: -1 }).limit(8).lean(),
    ReadModel.countDocuments(),
  ]);

  const statusCounts = { CREATED: 0, LOADED: 0, IN_TRANSIT: 0, AT_PORT: 0, DELIVERED: 0 };
  statusAgg.forEach((s) => { statusCounts[s._id] = s.count; });
  const dayMap = new Map(perDay.map((d) => [d._id, d.count]));
  const eventsPerDay = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    eventsPerDay.push({ date: d, count: dayMap.get(d) || 0 });
  }
  return {
    totalShipments: total,
    statusCounts,
    temperatureAlerts: { shipmentsAffected: spikes[0] ? spikes[0].shipments : 0, totalSpikes: spikes[0] ? spikes[0].total : 0 },
    eventsPerDay,
    eventsByType: byType.map((t) => ({ eventType: t._id, count: t.count })),
    recentEvents: recent.map(eventStore.toPublic),
  };
}

module.exports = { listShipments, getShipment, getTimeline, getStateAt, getHistory, getTemperatures, analyticsSummary };
