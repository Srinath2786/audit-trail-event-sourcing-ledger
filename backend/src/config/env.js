require('dotenv').config();

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || (nodeEnv === 'production' ? '' : 'dev-only-secret-change-me');
if (!jwtSecret || jwtSecret.length < 16) {
  throw new Error('JWT_SECRET must be set (16+ characters) in production');
}

if (nodeEnv === 'production') {
  ['MONGODB_URI', 'CORS_ORIGINS'].forEach((k) => {
    if (!process.env[k]) throw new Error(`${k} must be set in production`);
  });
}

const int = (name, fallback) => (Number.isFinite(Number(process.env[name])) && process.env[name] ? Number(process.env[name]) : fallback);

module.exports = {
  nodeEnv,
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/audit-trail',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 12,
  projectionIntervalMs: int('PROJECTION_INTERVAL_MS', 2000),
  // A missing sequence number is treated as lost only after this long (in-flight inserts finish in ms).
  seqGapTimeoutMs: int('SEQ_GAP_TIMEOUT_MS', 15000),
  // How often the worker re-checks every shipment's read model against the event store.
  reconcileIntervalMs: int('RECONCILE_INTERVAL_MS', 30000),
  // Idempotency: how long a duplicate waits for the first request, and when an unfinished claim counts as abandoned.
  idempotencyWaitMs: int('IDEMPOTENCY_WAIT_MS', 5000),
  idempotencyLockTimeoutMs: int('IDEMPOTENCY_LOCK_TIMEOUT_MS', 30000),
};
