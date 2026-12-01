const config = require('./config/env');
const { connectDb } = require('./config/db');
const { createApp } = require('./app');
const projection = require('./services/projectionService');
const Event = require('./models/Event');
const ReadModel = require('./models/ShipmentReadModel');
const User = require('./models/User');
const IdempotencyRecord = require('./models/IdempotencyRecord');
const Checkpoint = require('./models/ProjectionCheckpoint');
const mongoose = require('mongoose');
const logger = require('./utils/logger');

async function main() {
  await connectDb(config.mongoUri);
  // Make sure indexes (esp. the unique aggregateId+version index) exist before accepting writes.
  await Promise.all([Event.init(), ReadModel.init(), User.init(), IdempotencyRecord.init(), Checkpoint.init()]);
  projection.startWorker(config.projectionIntervalMs);
  const server = createApp().listen(config.port, () => logger.info(`API listening on port ${config.port}`));

  const shutdown = () => {
    projection.stopWorker();
    server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

process.on('unhandledRejection', (reason) => logger.error('Unhandled rejection', { message: String(reason && reason.message || reason) }));
mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));

main().catch((err) => { logger.error('Startup failed', { message: err.message }); process.exit(1); });
