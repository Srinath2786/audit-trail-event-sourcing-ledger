const { replay, decide, apply, STATUS, EVENT_TYPES } = require('../src/domain/shipment');
const { computeEventHash, GENESIS_HASH } = require('../src/domain/hash');
const { advanceWatermark } = require('../src/domain/watermark');
const { fingerprint, deriveAggregateId } = require('../src/domain/idempotency');

const ev = (version, eventType, payload, ts) => ({
  aggregateId: 'a1', version, eventType, payload, timestamp: new Date(ts), actorId: 'u1',
});

const created = ev(1, EVENT_TYPES.CONTAINER_CREATED,
  { containerId: 'CONT-1', origin: 'A', destination: 'B', minTemp: 2, maxTemp: 8 }, '2026-01-01T00:00:00Z');

describe('shipment domain', () => {
  test('replay builds state from events', () => {
    const s = replay([created, ev(2, EVENT_TYPES.LOADED_ON_SHIP, { vessel: 'V' }, '2026-01-01T01:00:00Z')]);
    expect(s.status).toBe(STATUS.LOADED);
    expect(s.version).toBe(2);
    expect(s.currentLocation).toBe('A');
  });

  test('temperature outside thresholds becomes a TEMPERATURE_SPIKE', () => {
    const state = replay([created]);
    expect(decide(state, { type: 'RECORD_TEMPERATURE', payload: { temperature: 5 } }).eventType).toBe('TEMPERATURE_RECORDED');
    const spike = decide(state, { type: 'RECORD_TEMPERATURE', payload: { temperature: 12 } });
    expect(spike.eventType).toBe('TEMPERATURE_SPIKE');
    expect(spike.payload.breach).toBe('HIGH');
    expect(decide(state, { type: 'RECORD_TEMPERATURE', payload: { temperature: -3 } }).payload.breach).toBe('LOW');
  });

  test('invalid transitions are rejected', () => {
    const state = replay([created]);
    expect(() => decide(state, { type: 'COMPLETE_DELIVERY', payload: { receivedBy: 'x' } })).toThrow(/AT_PORT/);
    expect(() => decide(state, { type: 'UPDATE_LOCATION', payload: { location: 'x' } })).toThrow();
    expect(() => decide(null, { type: 'LOAD_ON_SHIP', payload: {} })).toThrow(/does not exist/);
    expect(() => decide(state, { type: 'CREATE_CONTAINER', payload: {} })).toThrow(/already exists/);
  });

  test('delivered shipments only accept notes', () => {
    let s = replay([created]);
    const steps = [['LOAD_ON_SHIP', { vessel: 'V' }], ['ARRIVE_AT_PORT', { port: 'P' }], ['COMPLETE_DELIVERY', { receivedBy: 'R' }]];
    steps.forEach(([type, payload]) => {
      const d = decide(s, { type, payload });
      s = apply(s, { aggregateId: 'a1', version: s.version + 1, eventType: d.eventType, payload: d.payload, timestamp: new Date(), actorId: 'u1' });
    });
    expect(s.status).toBe(STATUS.DELIVERED);
    expect(() => decide(s, { type: 'RECORD_TEMPERATURE', payload: { temperature: 4 } })).toThrow(/delivered/);
    expect(decide(s, { type: 'ADD_NOTE', payload: { note: 'ok' } }).eventType).toBe('NOTE_ADDED');
  });
});

describe('hash chain covers every stored field', () => {
  const base = {
    eventId: 'e-1', seq: 7, aggregateId: 'a1', version: 1, eventType: 'NOTE_ADDED', payload: { b: 1, a: 2 },
    timestamp: new Date('2026-01-01T00:00:00Z'), recordedAt: new Date('2026-01-01T00:00:01Z'),
    actorId: 'u1', actorName: 'Alice', metadata: { idempotencyKey: 'key-12345', correlationId: 'req-1' },
  };
  const h = (e) => computeEventHash(e, GENESIS_HASH);

  test('is deterministic and independent of key order', () => {
    expect(h(base)).toBe(h({ ...base, payload: { a: 2, b: 1 }, metadata: { correlationId: 'req-1', idempotencyKey: 'key-12345' } }));
  });

  const changes = {
    payload: { payload: { a: 2, b: 2 } },
    actorId: { actorId: 'u2' },
    actorName: { actorName: 'Mallory' },
    eventId: { eventId: 'e-2' },
    seq: { seq: 8 },
    aggregateId: { aggregateId: 'a2' },
    version: { version: 2 },
    eventType: { eventType: 'LOADED_ON_SHIP' },
    timestamp: { timestamp: new Date('2026-01-02T00:00:00Z') },
    recordedAt: { recordedAt: new Date('2026-01-02T00:00:00Z') },
    'metadata.idempotencyKey': { metadata: { ...base.metadata, idempotencyKey: 'other-key' } },
    'metadata.correlationId': { metadata: { ...base.metadata, correlationId: 'req-2' } },
    'metadata removed': { metadata: {} },
  };
  Object.entries(changes).forEach(([name, change]) => {
    test(`changing ${name} changes the hash`, () => {
      expect(h({ ...base, ...change })).not.toBe(h(base));
    });
  });

  test('changing the previous hash changes the hash', () => {
    expect(computeEventHash(base, 'f'.repeat(64))).not.toBe(h(base));
  });
});

describe('projection watermark', () => {
  const T = 15000;
  const adv = (o) => advanceWatermark({ gap: null, now: 1000, timeoutMs: T, ...o });

  test('advances through contiguous sequence numbers', () => {
    expect(adv({ lastSeq: 0, seqs: [1, 2, 3] })).toEqual({ watermark: 3, gap: null, skipped: [] });
  });
  test('does not skip past a missing number (seq 5 allocated, seq 6 visible)', () => {
    expect(adv({ lastSeq: 4, seqs: [6] })).toEqual({ watermark: 4, gap: { seq: 5, since: 1000 }, skipped: [] });
  });
  test('keeps the original gap start time on later passes', () => {
    const r = adv({ lastSeq: 4, seqs: [6], gap: { seq: 5, since: 500 }, now: 2000 });
    expect(r.watermark).toBe(4);
    expect(r.gap).toEqual({ seq: 5, since: 500 });
  });
  test('moves on once the late event arrives', () => {
    expect(adv({ lastSeq: 4, seqs: [5, 6], gap: { seq: 5, since: 500 } })).toEqual({ watermark: 6, gap: null, skipped: [] });
  });
  test('skips a gap only after the timeout', () => {
    const r = adv({ lastSeq: 4, seqs: [6, 7], gap: { seq: 5, since: 1000 }, now: 1000 + T });
    expect(r.watermark).toBe(7);
    expect(r.skipped).toEqual([[5, 5]]);
  });
  test('handles several gaps and unsorted input', () => {
    const r = adv({ lastSeq: 0, seqs: [3, 1, 2, 6] });
    expect(r.watermark).toBe(3);
    expect(r.gap.seq).toBe(4);
  });
  test('ignores numbers at or below the checkpoint', () => {
    expect(adv({ lastSeq: 5, seqs: [3, 4, 5] })).toEqual({ watermark: 5, gap: null, skipped: [] });
  });
});

describe('idempotency helpers', () => {
  test('fingerprint ignores key order and detects changes', () => {
    const a = { type: 'ADD_NOTE', expectedVersion: 1, payload: { note: 'x', z: 1 } };
    expect(fingerprint(a)).toBe(fingerprint({ payload: { z: 1, note: 'x' }, expectedVersion: 1, type: 'ADD_NOTE' }));
    expect(fingerprint(a)).not.toBe(fingerprint({ ...a, payload: { note: 'y', z: 1 } }));
    expect(fingerprint(a)).not.toBe(fingerprint({ ...a, expectedVersion: 2 }));
  });
  test('derived aggregate id is stable, per user and per key, and route-safe', () => {
    const id = deriveAggregateId('user-1', 'key-12345');
    expect(id).toBe(deriveAggregateId('user-1', 'key-12345'));
    expect(id).not.toBe(deriveAggregateId('user-2', 'key-12345'));
    expect(id).not.toBe(deriveAggregateId('user-1', 'key-67890'));
    expect(/^[a-f0-9-]{36}$/.test(id)).toBe(true);
  });
});
