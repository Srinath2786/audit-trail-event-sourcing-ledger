const { randomUUID } = require('crypto');
const asyncHandler = require('../utils/asyncHandler');
const { AppError } = require('../utils/errors');
const commands = require('../services/commandService');
const queries = require('../services/queryService');
const eventStore = require('../services/eventStore');

const idempotencyKey = (req) => {
  const key = req.get('Idempotency-Key');
  if (key && (key.length < 8 || key.length > 100)) throw new AppError(400, 'BAD_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8-100 characters');
  return key || undefined;
};

const correlationId = (req) => {
  const id = req.get('X-Correlation-Id');
  if (!id) return undefined;
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(id)) throw new AppError(400, 'BAD_CORRELATION_ID', 'X-Correlation-Id may contain letters, digits, . _ - (max 100)');
  return id;
};

exports.create = asyncHandler(async (req, res) => {
  const result = await commands.execute({
    aggregateId: randomUUID(),
    command: { type: 'CREATE_CONTAINER', payload: req.validated.body },
    expectedVersion: 0,
    actor: req.user,
    idempotencyKey: idempotencyKey(req),
    correlationId: correlationId(req),
  });
  res.status(201).json({ data: result });
});

exports.command = asyncHandler(async (req, res) => {
  const { type, expectedVersion, payload } = req.validated.body;
  const result = await commands.execute({
    aggregateId: req.params.id,
    command: { type, payload },
    expectedVersion,
    actor: req.user,
    idempotencyKey: idempotencyKey(req),
    correlationId: correlationId(req),
  });
  res.status(201).json({ data: result });
});

exports.list = asyncHandler(async (req, res) => {
  res.json({ data: await queries.listShipments(req.validated.query) });
});

exports.get = asyncHandler(async (req, res) => {
  res.json({ data: await queries.getShipment(req.params.id) });
});

exports.events = asyncHandler(async (req, res) => {
  res.json({ data: await queries.getTimeline(req.params.id) });
});

exports.state = asyncHandler(async (req, res) => {
  res.json({ data: await queries.getStateAt(req.params.id, req.validated.query) });
});

exports.history = asyncHandler(async (req, res) => {
  res.json({ data: await queries.getHistory(req.params.id) });
});

exports.temperatures = asyncHandler(async (req, res) => {
  res.json({ data: await queries.getTemperatures(req.params.id) });
});

exports.verify = asyncHandler(async (req, res) => {
  const result = await eventStore.verifyChain(req.params.id);
  if (result.valid && result.eventsChecked === 0) throw new AppError(404, 'NOT_FOUND', 'Shipment not found');
  res.json({ data: result });
});
