const rateLimit = require('express-rate-limit');
const config = require('../config/env');

const make = (windowMs, limit, message) => rateLimit({
  windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
  skip: () => config.nodeEnv === 'test',
  handler: (req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message } }),
});

module.exports = {
  apiLimiter: make(15 * 60 * 1000, 600, 'Too many requests. Please slow down.'),
  authLimiter: make(15 * 60 * 1000, 30, 'Too many authentication attempts. Try again later.'),
};
