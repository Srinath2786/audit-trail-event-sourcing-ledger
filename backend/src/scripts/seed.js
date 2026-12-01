// Creates demo users and shipments (real events, back-dated so time travel has something to show).
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const config = require('../config/env');
const { connectDb } = require('../config/db');
const User = require('../models/User');
const Event = require('../models/Event');
const ReadModel = require('../models/ShipmentReadModel');
const { execute } = require('../services/commandService');
const projection = require('../services/projectionService');

const DEMO_PASSWORD = 'Passw0rd!demo';

async function ensureUser(name, email, role) {
  let u = await User.findOne({ email });
  if (!u) u = await User.create({ name, email, role, passwordHash: await bcrypt.hash(DEMO_PASSWORD, config.bcryptRounds) });
  return { id: u.id, name: u.name };
}

async function build(actor, daysAgo, steps) {
  const aggregateId = randomUUID();
  let t = Date.now() - daysAgo * 864e5;
  let version = 0;
  for (const [type, payload, afterHours] of steps) {
    t += afterHours * 36e5;
    const r = await execute({ aggregateId, command: { type, payload }, expectedVersion: version, actor, occurredAt: new Date(t) });
    version = r.state.version;
  }
}

async function main() {
  await connectDb(config.mongoUri);
  await Promise.all([Event.init(), ReadModel.init(), User.init()]);
  await ensureUser('Demo Admin', 'admin@audittrail.dev', 'ADMIN');
  const op = await ensureUser('Demo Operator', 'operator@audittrail.dev', 'OPERATOR');
  await ensureUser('Demo Viewer', 'viewer@audittrail.dev', 'VIEWER');

  if (await Event.countDocuments()) {
    console.log('Events already exist; skipping demo shipments.');
  } else {
    const create = (o, d, min, max, desc) => ['CREATE_CONTAINER', { origin: o, destination: d, minTemp: min, maxTemp: max, description: desc }, 0];
    await build(op, 8, [
      create('Chennai, IN', 'Rotterdam, NL', 2, 8, 'Vaccine cold-chain, 40 pallets'),
      ['LOAD_ON_SHIP', { vessel: 'MV Horizon Star' }, 6],
      ['RECORD_TEMPERATURE', { temperature: 4.2, sensorId: 'S-01' }, 2],
      ['UPDATE_LOCATION', { location: 'Indian Ocean' }, 24],
      ['RECORD_TEMPERATURE', { temperature: 5.1, sensorId: 'S-01' }, 12],
      ['RECORD_TEMPERATURE', { temperature: 9.8, sensorId: 'S-01' }, 12],
      ['ADD_NOTE', { note: 'Reefer unit alarm acknowledged by crew' }, 1],
      ['RECORD_TEMPERATURE', { temperature: 6.0, sensorId: 'S-01' }, 6],
      ['UPDATE_LOCATION', { location: 'Suez Canal' }, 36],
      ['ARRIVE_AT_PORT', { port: 'Port of Rotterdam' }, 72],
      ['COMPLETE_DELIVERY', { receivedBy: 'J. de Vries' }, 10],
    ]);
    await build(op, 5, [
      create('Shanghai, CN', 'Los Angeles, US', -22, -15, 'Frozen seafood, 18 tonnes'),
      ['LOAD_ON_SHIP', { vessel: 'MV Pacific Dawn' }, 4],
      ['RECORD_TEMPERATURE', { temperature: -19.0, sensorId: 'S-07' }, 3],
      ['UPDATE_LOCATION', { location: 'North Pacific' }, 30],
      ['RECORD_TEMPERATURE', { temperature: -18.4, sensorId: 'S-07' }, 10],
      ['RECORD_TEMPERATURE', { temperature: -12.6, sensorId: 'S-07' }, 14],
      ['RECORD_TEMPERATURE', { temperature: -17.9, sensorId: 'S-07' }, 8],
    ]);
    await build(op, 3, [
      create('Santos, BR', 'Hamburg, DE', 1, 6, 'Fresh produce, mixed'),
      ['LOAD_ON_SHIP', { vessel: 'MV Atlantic Crest' }, 5],
      ['RECORD_TEMPERATURE', { temperature: 3.3, sensorId: 'S-12' }, 6],
      ['UPDATE_LOCATION', { location: 'South Atlantic' }, 20],
      ['ARRIVE_AT_PORT', { port: 'Port of Hamburg' }, 40],
    ]);
    await build(op, 1, [create('Mumbai, IN', 'Dubai, AE', 15, 25, 'Electronics, climate sensitive')]);
    console.log('Demo shipments created.');
  }
  await projection.rebuildAll();
  console.log(`Seed complete. Demo logins (password: ${DEMO_PASSWORD}): admin@audittrail.dev, operator@audittrail.dev, viewer@audittrail.dev`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
