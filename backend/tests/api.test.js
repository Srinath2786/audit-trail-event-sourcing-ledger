process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.BCRYPT_ROUNDS = '4';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const request = require('supertest');
const { createApp } = require('../src/app');
const Event = require('../src/models/Event');
const ReadModel = require('../src/models/ShipmentReadModel');
const User = require('../src/models/User');
const IdempotencyRecord = require('../src/models/IdempotencyRecord');
const commandService = require('../src/services/commandService');
const projection = require('../src/services/projectionService');

let mongod; let app; let admin; let operator; let viewer;

const register = async (name, email) => {
  const res = await request(app).post('/api/auth/register').send({ name, email, password: 'Passw0rd!' });
  return { token: res.body.data.token, id: res.body.data.user.id, role: res.body.data.user.role };
};
const auth = (u) => ({ Authorization: `Bearer ${u.token}` });
const createShipment = async (body = {}) => {
  const res = await request(app).post('/api/shipments').set(auth(operator))
    .send({ origin: 'Chennai', destination: 'Rotterdam', minTemp: 2, maxTemp: 8, ...body });
  return res.body.data;
};
const cmd = (id, type, expectedVersion, payload, headers = {}) =>
  request(app).post(`/api/shipments/${id}/commands`).set(auth(operator)).set(headers).send({ type, expectedVersion, payload });
const settle = () => new Promise((r) => setTimeout(r, 150));

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([Event.init(), ReadModel.init(), User.init(), IdempotencyRecord.init()]);
  app = createApp();
  admin = await register('Admin', 'admin@test.dev');
  operator = await register('Operator', 'op@test.dev');
  viewer = await register('Viewer', 'viewer@test.dev');
  await request(app).patch(`/api/users/${operator.id}/role`).set(auth(admin)).send({ role: 'OPERATOR' });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe('authentication & authorization', () => {
  test('first user is ADMIN, later users are VIEWER', () => {
    expect(admin.role).toBe('ADMIN');
    expect(viewer.role).toBe('VIEWER');
  });
  test('rejects weak passwords and duplicate emails', async () => {
    const weak = await request(app).post('/api/auth/register').send({ name: 'X Y', email: 'x@test.dev', password: 'short' });
    expect(weak.status).toBe(400);
    const dup = await request(app).post('/api/auth/register').send({ name: 'Admin', email: 'admin@test.dev', password: 'Passw0rd!' });
    expect(dup.status).toBe(409);
  });
  test('login works and wrong password is 401', async () => {
    const ok = await request(app).post('/api/auth/login').send({ email: 'admin@test.dev', password: 'Passw0rd!' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.passwordHash).toBeUndefined();
    const bad = await request(app).post('/api/auth/login').send({ email: 'admin@test.dev', password: 'nope' });
    expect(bad.status).toBe(401);
  });
  test('protected routes need a token; viewers cannot write', async () => {
    expect((await request(app).get('/api/shipments')).status).toBe(401);
    const res = await request(app).post('/api/shipments').set(auth(viewer)).send({ origin: 'A1', destination: 'B1' });
    expect(res.status).toBe(403);
    expect((await request(app).get('/api/users').set(auth(operator))).status).toBe(403);
  });
});

describe('shipment lifecycle, events and CQRS', () => {
  test('full lifecycle appends ordered events and updates the read model', async () => {
    const created = await createShipment();
    const id = created.event.aggregateId;
    expect(created.state.status).toBe('CREATED');
    expect(created.event.version).toBe(1);

    let r = await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'MV Test' }); expect(r.status).toBe(201);
    r = await cmd(id, 'RECORD_TEMPERATURE', 2, { temperature: 5 }); expect(r.body.data.event.eventType).toBe('TEMPERATURE_RECORDED');
    r = await cmd(id, 'RECORD_TEMPERATURE', 3, { temperature: 11 }); expect(r.body.data.event.eventType).toBe('TEMPERATURE_SPIKE');
    r = await cmd(id, 'ARRIVE_AT_PORT', 4, { port: 'Rotterdam' }); expect(r.status).toBe(201);
    r = await cmd(id, 'COMPLETE_DELIVERY', 5, { receivedBy: 'Receiver' }); expect(r.body.data.state.status).toBe('DELIVERED');
    await settle();

    const timeline = await request(app).get(`/api/shipments/${id}/events`).set(auth(viewer));
    expect(timeline.body.data.map((e) => e.version)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(timeline.body.data[0].actor.name).toBe('Operator');

    const detail = await request(app).get(`/api/shipments/${id}`).set(auth(viewer));
    expect(detail.body.data.status).toBe('DELIVERED');
    expect(detail.body.data.version).toBe(6);
    expect(detail.body.data.spikeCount).toBe(1);

    const list = await request(app).get('/api/shipments?status=DELIVERED&q=chennai').set(auth(viewer));
    expect(list.body.data.total).toBeGreaterThanOrEqual(1);
  });

  test('business rules are enforced (422) and bad payloads rejected (400)', async () => {
    const { event } = await createShipment();
    const id = event.aggregateId;
    expect((await cmd(id, 'COMPLETE_DELIVERY', 1, { receivedBy: 'Nobody' })).status).toBe(422);
    expect((await cmd(id, 'LOAD_ON_SHIP', 1, {})).status).toBe(400);
    expect((await cmd('00000000-0000-0000-0000-000000000000', 'ADD_NOTE', 0, { note: 'x' })).status).toBe(404);
  });

  test('temperature analytics endpoint returns readings, thresholds and stats', async () => {
    const { event } = await createShipment();
    const id = event.aggregateId;
    await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'V1' });
    await cmd(id, 'RECORD_TEMPERATURE', 2, { temperature: 4 });
    await cmd(id, 'RECORD_TEMPERATURE', 3, { temperature: 9.5 });
    const res = await request(app).get(`/api/shipments/${id}/temperatures`).set(auth(viewer));
    expect(res.body.data.thresholds).toEqual({ min: 2, max: 8 });
    expect(res.body.data.stats).toMatchObject({ count: 2, spikes: 1, min: 4, max: 9.5 });
  });
});

describe('optimistic concurrency and idempotency', () => {
  test('stale expectedVersion is rejected with 409', async () => {
    const { event } = await createShipment();
    const id = event.aggregateId;
    await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'V1' });
    const stale = await cmd(id, 'UPDATE_LOCATION', 1, { location: 'Sea' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(stale.body.error.details.actualVersion).toBe(2);
  });

  test('two concurrent commands with the same version: exactly one wins', async () => {
    const { event } = await createShipment();
    const id = event.aggregateId;
    await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'V1' });
    const results = await Promise.all([
      cmd(id, 'UPDATE_LOCATION', 2, { location: 'Port A' }),
      cmd(id, 'UPDATE_LOCATION', 2, { location: 'Port B' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await Event.countDocuments({ aggregateId: id })).toBe(3);
  });

  test('idempotency key makes retries safe', async () => {
    const { event } = await createShipment();
    const id = event.aggregateId;
    const headers = { 'Idempotency-Key': 'retry-key-12345' };
    const first = await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'V1' }, headers);
    const retry = await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'V1' }, headers);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(201);
    expect(retry.body.data.replayed).toBe(true);
    expect(retry.body.data.event.eventId).toBe(first.body.data.event.eventId);
    expect(await Event.countDocuments({ aggregateId: id })).toBe(2);
  });
});

describe('append-only event store', () => {
  test('mongoose update and delete operations on events are blocked', async () => {
    await expect(Event.updateOne({}, { $set: { eventType: 'NOTE_ADDED' } })).rejects.toThrow(/append-only/);
    await expect(Event.deleteMany({})).rejects.toThrow(/append-only/);
    await expect(Event.findOneAndDelete({})).rejects.toThrow(/append-only/);
    const doc = await Event.findOne();
    doc.payload = { hacked: true };
    await expect(doc.save()).rejects.toThrow(/append-only/);
  });
  test('the API exposes no way to edit or delete events', async () => {
    const { event } = await createShipment();
    const base = `/api/shipments/${event.aggregateId}/events`;
    expect((await request(app).put(`${base}/${event.eventId}`).set(auth(admin)).send({})).status).toBe(404);
    expect((await request(app).delete(`${base}/${event.eventId}`).set(auth(admin))).status).toBe(404);
    expect((await request(app).delete(base).set(auth(admin))).status).toBe(404);
  });
});

describe('historical reconstruction', () => {
  test('state at an earlier time uses only events up to that time', async () => {
    const actor = { id: operator.id, name: 'Operator' };
    const id = '11111111-1111-4111-8111-111111111111';
    const t = (h) => new Date(Date.UTC(2026, 0, 1, h));
    const run = (type, payload, v, h) => commandService.execute({ aggregateId: id, command: { type, payload }, expectedVersion: v, actor, occurredAt: t(h) });
    await run('CREATE_CONTAINER', { origin: 'A1', destination: 'B1', minTemp: 2, maxTemp: 8 }, 0, 0);
    await run('LOAD_ON_SHIP', { vessel: 'V' }, 1, 1);
    await run('UPDATE_LOCATION', { location: 'Mid-ocean' }, 2, 5);
    await run('ARRIVE_AT_PORT', { port: 'Port B' }, 3, 10);
    await run('COMPLETE_DELIVERY', { receivedBy: 'R' }, 4, 12);

    const now = await request(app).get(`/api/shipments/${id}/state`).set(auth(viewer));
    expect(now.body.data.state.status).toBe('DELIVERED');

    const past = await request(app).get(`/api/shipments/${id}/state`).query({ at: t(6).toISOString() }).set(auth(viewer));
    expect(past.body.data.state.status).toBe('IN_TRANSIT');
    expect(past.body.data.state.currentLocation).toBe('Mid-ocean');
    expect(past.body.data.eventsApplied).toBe(3);

    const before = await request(app).get(`/api/shipments/${id}/state`).query({ at: new Date(Date.UTC(2025, 0, 1)).toISOString() }).set(auth(viewer));
    expect(before.body.data.state).toBeNull();

    const byVersion = await request(app).get(`/api/shipments/${id}/state?version=2`).set(auth(viewer));
    expect(byVersion.body.data.state.status).toBe('LOADED');

    const history = await request(app).get(`/api/shipments/${id}/history`).set(auth(viewer));
    expect(history.body.data.map((h) => h.state.status)).toEqual(['CREATED', 'LOADED', 'IN_TRANSIT', 'AT_PORT', 'DELIVERED']);
  });
});

describe('projections', () => {
  test('worker recovers a missing read model, and rebuild matches replay', async () => {
    const { event } = await createShipment();
    const id = event.aggregateId;
    await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'V1' });
    await settle();
    const before = await ReadModel.findOne({ aggregateId: id }).lean();
    expect(before.version).toBe(2);

    await ReadModel.deleteMany({});
    expect((await projection.checkConsistency()).consistent).toBe(false);
    await projection.tick();
    const recovered = await ReadModel.findOne({ aggregateId: id }).lean();
    expect(recovered.version).toBe(2);

    await ReadModel.deleteMany({});
    const rebuild = await request(app).post('/api/admin/projection/rebuild').set(auth(admin));
    expect(rebuild.status).toBe(200);
    const rebuilt = await request(app).get(`/api/shipments/${id}`).set(auth(viewer));
    expect(rebuilt.body.data.status).toBe('LOADED');
    expect((await projection.checkConsistency()).consistent).toBe(true);
    expect((await request(app).post('/api/admin/projection/rebuild').set(auth(operator))).status).toBe(403);
  });

  test('projecting the same aggregate twice does not duplicate it', async () => {
    const { event } = await createShipment();
    await projection.projectAggregate(event.aggregateId);
    await projection.projectAggregate(event.aggregateId);
    expect(await ReadModel.countDocuments({ aggregateId: event.aggregateId })).toBe(1);
  });
});

describe('hash chain verification', () => {
  test('valid chain passes; tampering is detected', async () => {
    const { event } = await createShipment();
    const id = event.aggregateId;
    await cmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'V1' });
    await cmd(id, 'RECORD_TEMPERATURE', 2, { temperature: 5 });

    const ok = await request(app).get(`/api/shipments/${id}/verify`).set(auth(viewer));
    expect(ok.body.data).toMatchObject({ valid: true, eventsChecked: 3 });

    // Simulate someone with raw database access rewriting history.
    await Event.collection.updateOne({ aggregateId: id, version: 2 }, { $set: { 'payload.vessel': 'FORGED' } });
    const bad = await request(app).get(`/api/shipments/${id}/verify`).set(auth(viewer));
    expect(bad.body.data.valid).toBe(false);
    expect(bad.body.data.brokenAtVersion).toBe(2);
  });
});

describe('analytics', () => {
  test('summary is computed from real data', async () => {
    await settle();
    const res = await request(app).get('/api/analytics/summary').set(auth(viewer));
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.totalShipments).toBeGreaterThan(0);
    expect(Object.values(d.statusCounts).reduce((a, b) => a + b, 0)).toBe(d.totalShipments);
    expect(d.eventsPerDay).toHaveLength(14);
    expect(d.recentEvents.length).toBeGreaterThan(0);
  });
});

describe('platform', () => {
  test('health check and unknown routes', async () => {
    expect((await request(app).get('/api/health')).body.db).toBe(true);
    expect((await request(app).get('/api/nope')).status).toBe(404);
  });
});
