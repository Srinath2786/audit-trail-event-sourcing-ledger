const jwt = require('jsonwebtoken');
const config = require('../config/env');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { AppError } = require('../utils/errors');

const authenticate = asyncHandler(async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch (e) {
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired token');
  }
  // Role is read from the database on every request, so role changes apply immediately.
  const user = await User.findById(payload.sub);
  if (!user) throw new AppError(401, 'INVALID_TOKEN', 'Account no longer exists');
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
  next();
});

const authorize = (...roles) => (req, res, next) => (
  roles.includes(req.user.role)
    ? next()
    : next(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action'))
);

module.exports = { authenticate, authorize };
