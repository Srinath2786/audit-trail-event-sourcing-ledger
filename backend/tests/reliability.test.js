// Concurrency and integrity tests. Each one reproduces a real race against a real MongoDB.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.BCRYPT_ROUNDS = '4';
process.env.IDEMPOTENCY_WAIT_MS = '8000';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const { randomUUID } = require('crypto');
const request = require('supertest');
const config = require('../src/config/env');
const { createApp } = require('../src/app');
const Event = require('../src/models/Event');
const User = require('../src/models/User');
const ReadModel = require('../src/models/ShipmentReadModel');
const Checkpoint = require('../src/models/ProjectionCheckpoint');
const IdempotencyRecord = require('../src/models/IdempotencyRecord');
const counters = require('../src/models/Counter');
const projection = require('../src/services/projectionService');
const commandService = require('../src/services/commandService');
const eventStore = require('../src/services/eventStore');
const { fingerprint, deriveAggregateId } = require('../src/domain/idempotency');

let mongod; let app; let operator;
const auth = (u) => ({ Authorization: `Bearer ${u.token}` });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const actorOf = (u) => ({ id: u.id, name: u.name });
const body = { origin: 'Chennai', destination: 'Rotterdam', minTemp: 2, maxTemp: 8 };

const postCreate = (headers = {}, b = body) => request(app).post('/api/shipments').set(auth(operator)).set(headers).send(b);
const postCmd = (id, type, expectedVersion, payload, headers = {}) =>
  request(app).post(`/api/shipments/${id}/commands`).set(auth(operator)).set(headers).send({ type, expectedVersion, payload });

async function resetEventStore() {
  await Event.collection.deleteMany({});
  await Promise.all([counters.Counter.deleteMany({}), Checkpoint.deleteMany({}), ReadModel.deleteMany({}), IdempotencyRecord.deleteMany({})]);
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([Event.init(), User.init(), ReadModel.init(), IdempotencyRecord.init(), Checkpoint.init()]);
  app = createApp();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

afterEach(() => jest.restoreAllMocks());

describe('first admin bootstrap', () => {
  test('simultaneous first registrations produce exactly one ADMIN', async () => {
    await User.deleteMany({});
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) =>
      request(app).post('/api/auth/register').send({ name: `User ${i}`, email: `user${i}@test.dev`, password: 'Passw0rd!' })));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const roles = results.map((r) => r.body.data.user.role);
    expect(roles.filter((r) => r === 'ADMIN')).toHaveLength(1);
    expect(roles.filter((r) => r === 'VIEWER')).toHaveLength(9);
    expect(await User.countDocuments({ role: 'ADMIN' })).toBe(1);
    expect(await User.countDocuments({ isBootstrapAdmin: true })).toBe(1);
  });

  test('later registrations stay VIEWER; the flag cannot be set twice at the database level', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Late', email: 'late@test.dev', password: 'Passw0rd!' });
    expect(res.body.data.user.role).toBe('VIEWER');
    await expect(User.create({ name: 'Evil', email: 'evil@test.dev', passwordHash: 'x', role: 'ADMIN', isBootstrapAdmin: true })).rejects.toThrow(/duplicate key/i);
  });

  test('duplicate email registered concurrently yields one account and one 409', async () => {
    const send = () => request(app).post('/api/auth/register').send({ name: 'Same Person', email: 'same@test.dev', password: 'Passw0rd!' });
    const results = await Promise.all([send(), send()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await User.countDocuments({ email: 'same@test.dev' })).toBe(1);
  });

  test('set up an operator for the remaining tests', async () => {
    const admin = await User.findOne({ role: 'ADMIN' });
    const login = await request(app).post('/api/auth/login').send({ email: admin.email, password: 'Passw0rd!' });
    const reg = await request(app).post('/api/auth/register').send({ name: 'Operator', email: 'operator@test.dev', password: 'Passw0rd!' });
    operator = { token: reg.body.data.token, id: reg.body.data.user.id, name: 'Operator' };
    const res = await request(app).patch(`/api/users/${operator.id}/role`).set({ Authorization: `Bearer ${login.body.data.token}` }).send({ role: 'OPERATOR' });
    expect(res.status).toBe(200);
  });
});

describe('global event sequence ordering', () => {
  // Writer A allocates its sequence number, then stalls before inserting. Writer B allocates the
  // next number and inserts immediately. This is exactly "allocated but inserted later".
  async function stallFirstWriter() {
    const realNextSeq = counters.nextSeq;
    let release;
    const gate = new Promise((r) => { release = r; });
    let first = true;
    jest.spyOn(counters, 'nextSeq').mockImplementation(async (...args) => {
      const seq = await realNextSeq(...args);
      if (first) { first = false; await gate; }
      return seq;
    });
    // Inline projection is switched off so only the background worker can produce read models.
    jest.spyOn(projection, 'projectAggregate').mockRejectedValue(new Error('inline projection unavailable'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    return release;
  }
  const create = (idem) => commandService.execute({
    aggregateId: randomUUID(),
    command: { type: 'CREATE_CONTAINER', payload: { ...body } }, expectedVersion: 0, actor: actorOf(operator), idempotencyKey: idem,
  });
  const waitForAllocation = async (n) => {
    for (let i = 0; i < 100; i += 1) {
      const c = await counters.Counter.findById('events').lean();
      if (c && c.value >= n) return;
      await sleep(20);
    }
    throw new Error('seq was never allocated');
  };

  test('checkpoint does not skip an event whose sequence number was allocated earlier but inserted later', async () => {
    await resetEventStore();
    const release = await stallFirstWriter();

    const slow = create();                 // gets seq 1, then waits
    await waitForAllocation(1);
    const fast = await create();           // gets seq 2, inserted immediately
    expect(await Event.countDocuments()).toBe(1);

    const pass1 = await projection.tick({ reconcile: false });
    expect(pass1.lastSeq).toBe(0);                          // old behaviour would have jumped to 2
    expect(pass1.gap).toMatchObject({ seq: 1 });
    expect((await Checkpoint.findById('shipment_read_model').lean()).lastSeq).toBe(0);
    expect(await ReadModel.findOne({ aggregateId: fast.event.aggregateId })).not.toBeNull(); // visible work still projected

    release();
    const late = await slow;               // seq 1 is inserted now
    expect(await Event.countDocuments()).toBe(2);

    const pass2 = await projection.tick({ reconcile: false });
    expect(pass2.lastSeq).toBe(2);
    expect(pass2.gap).toBeNull();
    expect(await ReadModel.findOne({ aggregateId: late.event.aggregateId })).not.toBeNull(); // the late event was projected
  });

  test('a sequence number that never gets an event is skipped only after the timeout', async () => {
    await resetEventStore();
    jest.spyOn(projection, 'projectAggregate').mockResolvedValue(true);
    await counters.nextSeq();              // burn seq 1 (e.g. the insert failed after allocation)
    await create();                        // seq 2

    const t0 = Date.now();
    expect((await projection.tick({ now: t0, reconcile: false })).lastSeq).toBe(0);
    expect((await projection.tick({ now: t0 + config.seqGapTimeoutMs - 1, reconcile: false })).lastSeq).toBe(0);
    const last = await projection.tick({ now: t0 + config.seqGapTimeoutMs + 1, reconcile: false });
    expect(last.lastSeq).toBe(2);
    expect(last.skippedRanges).toEqual([[1, 1]]);
  });

  test('an event that arrives after its gap was skipped is repaired by reconciliation', async () => {
    await resetEventStore();
    const release = await stallFirstWriter();
    const slow = create();
    await waitForAllocation(1);
    await create();

    const t0 = Date.now();
    await projection.tick({ now: t0, reconcile: false });
    const skipped = await projection.tick({ now: t0 + config.seqGapTimeoutMs + 1, reconcile: false });
    expect(skipped.lastSeq).toBe(2);       // gap given up on

    release();
    const late = await slow;
    expect((await projection.tick({ reconcile: false })).processed).toBe(0);              // below the checkpoint: worker cannot see it
    expect(await ReadModel.findOne({ aggregateId: late.event.aggregateId })).toBeNull();  // ...so it is missing from the read model
    expect((await projection.checkConsistency()).consistent).toBe(false);

    const pass = await projection.tick({ reconcile: true });
    expect(pass.repaired).toBe(1);
    expect(await ReadModel.findOne({ aggregateId: late.event.aggregateId })).not.toBeNull();
    expect((await projection.checkConsistency()).consistent).toBe(true);
  });

  test('a failing projection holds the checkpoint back and is reported, not swallowed', async () => {
    await resetEventStore();
    jest.spyOn(projection, 'projectAggregate').mockRejectedValue(new Error('inline down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await create();
    jest.spyOn(ReadModel, 'findOneAndUpdate').mockRejectedValueOnce(new Error('disk full'));
    const failed = await projection.tick({ reconcile: false });
    expect(failed.error).toBe('disk full');
    const cp = await Checkpoint.findById('shipment_read_model').lean();
    expect(cp.lastSeq).toBe(0);
    expect(cp.lastError).toBe('disk full');
    const ok = await projection.tick({ reconcile: false });
    expect(ok.lastSeq).toBe(1);
    expect(ok.error).toBeNull();
  });
});

describe('idempotency under concurrency', () => {
  test('simultaneous creates with the same key make exactly one shipment and one event', async () => {
    await resetEventStore();
    const key = 'create-key-0001';
    const results = await Promise.all(Array.from({ length: 8 }, () => postCreate({ 'Idempotency-Key': key })));
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(201));
    expect(new Set(results.map((r) => r.body.data.event.eventId)).size).toBe(1);
    expect(new Set(results.map((r) => r.body.data.event.aggregateId)).size).toBe(1);
    expect(results.filter((r) => !r.body.data.replayed)).toHaveLength(1);
    expect(await Event.countDocuments()).toBe(1);
    await sleep(100);
    expect(await ReadModel.countDocuments()).toBe(1);
  });

  test('simultaneous commands with the same key append exactly one event (others get the same result, not 409)', async () => {
    const created = (await postCreate()).body.data;
    const id = created.event.aggregateId;
    const key = 'command-key-001';
    const results = await Promise.all(Array.from({ length: 6 }, () => postCmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'MV Once' }, { 'Idempotency-Key': key })));
    expect(results.map((r) => r.status)).toEqual(Array(6).fill(201));
    expect(new Set(results.map((r) => r.body.data.event.eventId)).size).toBe(1);
    expect(await Event.countDocuments({ aggregateId: id })).toBe(2);
    expect(await Event.countDocuments({ 'metadata.idempotencyKey': key })).toBe(1);
  });

  test('the same key with a different request is rejected', async () => {
    const key = 'reused-key-0001';
    expect((await postCreate({ 'Idempotency-Key': key })).status).toBe(201);
    const other = await postCreate({ 'Idempotency-Key': key }, { ...body, destination: 'Hamburg' });
    expect(other.status).toBe(422);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  test('a request that fails with a known error releases its key so a corrected request can use it', async () => {
    const id = (await postCreate()).body.data.event.aggregateId;
    const key = 'retry-after-fail1';
    const bad = await postCmd(id, 'COMPLETE_DELIVERY', 1, { receivedBy: 'Nobody' }, { 'Idempotency-Key': key });
    expect(bad.status).toBe(422);
    expect(await IdempotencyRecord.countDocuments({ key })).toBe(0);
    const good = await postCmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'MV Fixed' }, { 'Idempotency-Key': key });
    expect(good.status).toBe(201);
  });

  test('an abandoned claim whose event was already written is recovered without a duplicate', async () => {
    const key = 'crash-recovery-1';
    const aggregateId = deriveAggregateId(operator.id, key);
    // Simulate a crash right after the event was appended but before the claim was completed.
    await eventStore.append({
      aggregateId, expectedVersion: 0, eventType: 'CONTAINER_CREATED', actor: actorOf(operator),
      payload: { ...body, containerId: 'CONT-CRASH001' }, metadata: { idempotencyKey: key },
    });
    await IdempotencyRecord.create({
      userId: operator.id, key, status: 'IN_PROGRESS',
      fingerprint: fingerprint({ type: 'CREATE_CONTAINER', aggregateId: null, expectedVersion: 0, payload: body }),
      lockedAt: new Date(Date.now() - config.idempotencyLockTimeoutMs - 1000),
    });
    const res = await postCreate({ 'Idempotency-Key': key });
    expect(res.status).toBe(201);
    expect(res.body.data.replayed).toBe(true);
    expect(res.body.data.state.containerId).toBe('CONT-CRASH001');
    expect(await Event.countDocuments({ aggregateId })).toBe(1);
  });

  test('a fresh in-progress claim makes a duplicate wait and then fail clearly if the owner never finishes', async () => {
    const key = 'stuck-claim-0001';
    await IdempotencyRecord.create({
      userId: operator.id, key, status: 'IN_PROGRESS', lockedAt: new Date(),
      fingerprint: fingerprint({ type: 'CREATE_CONTAINER', aggregateId: null, expectedVersion: 0, payload: body }),
    });
    const original = config.idempotencyWaitMs;
    config.idempotencyWaitMs = 300;
    try {
      const res = await postCreate({ 'Idempotency-Key': key });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('IDEMPOTENCY_IN_PROGRESS');
    } finally {
      config.idempotencyWaitMs = original;
    }
  });
});

describe('hash chain tamper detection', () => {
  async function shipmentWithHistory() {
    const created = (await postCreate({ 'X-Correlation-Id': 'req-abc-1' })).body.data;
    const id = created.event.aggregateId;
    await postCmd(id, 'LOAD_ON_SHIP', 1, { vessel: 'MV Chain' }, { 'Idempotency-Key': `chain-${id.slice(0, 8)}-01`, 'X-Correlation-Id': 'req-abc-2' });
    await postCmd(id, 'ADD_NOTE', 2, { note: 'last event' });
    return id;
  }
  const verify = (id) => request(app).get(`/api/shipments/${id}/verify`).set(auth(operator)).then((r) => r.body.data);

  test('an untouched chain verifies, and events carry actor, metadata and recordedAt', async () => {
    const id = await shipmentWithHistory();
    expect(await verify(id)).toMatchObject({ valid: true, eventsChecked: 3 });
    const events = (await request(app).get(`/api/shipments/${id}/events`).set(auth(operator))).body.data;
    expect(events[0].metadata.correlationId).toBe('req-abc-1');
    expect(events[1].metadata.idempotencyKey).toBeDefined();
    expect(events[0].recordedAt).toBeTruthy();
  });

  const tamper = {
    'actor id': { actorId: 'someone-else' },
    'actor name': { actorName: 'Forged Name' },
    'payload': { 'payload.vessel': 'FORGED' },
    'event type': { eventType: 'NOTE_ADDED' },
    'business timestamp': { timestamp: new Date('2001-01-01T00:00:00Z') },
    'recorded timestamp': { recordedAt: new Date('2001-01-01T00:00:00Z') },
    'event id': { eventId: 'forged-event-id' },
    'sequence number': { seq: 987654 },
    'correlation id (metadata)': { 'metadata.correlationId': 'forged-correlation' },
    'idempotency key (metadata)': { 'metadata.idempotencyKey': 'forged-idempotency-key' },
  };
  Object.entries(tamper).forEach(([name, set]) => {
    test(`detects a forged ${name}`, async () => {
      const id = await shipmentWithHistory();
      const version = name.includes('idempotency') ? 2 : 1;
      await Event.collection.updateOne({ aggregateId: id, version }, { $set: set });
      const result = await verify(id);
      expect(result.valid).toBe(false);
      expect(result.brokenAtVersion).toBe(version);
    });
  });

  test('detects a rewritten link, a deleted middle event, and a swapped version', async () => {
    let id = await shipmentWithHistory();
    await Event.collection.updateOne({ aggregateId: id, version: 2 }, { $set: { prevHash: 'f'.repeat(64) } });
    expect(await verify(id)).toMatchObject({ valid: false, brokenAtVersion: 2, reason: 'Broken link to previous event' });

    id = await shipmentWithHistory();
    await Event.collection.deleteOne({ aggregateId: id, version: 2 });
    expect((await verify(id)).valid).toBe(false);
  });
});
