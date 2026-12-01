const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config/env');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { AppError } = require('../utils/errors');
const { ROLES } = require('../utils/roles');

const sign = (user) => jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
  algorithm: 'HS256', expiresIn: config.jwtExpiresIn,
});

// Used so a login for an unknown email takes about as long as a real one.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 4);

// The first admin is claimed atomically by the database: User has a partial UNIQUE index on
// isBootstrapAdmin, so when several people register at the same instant exactly one insert succeeds
// and the rest fall back to VIEWER. With ADMIN_EMAIL set, only that (unique) email becomes ADMIN.
async function createUser({ name, email, passwordHash }) {
  const wantsAdmin = config.adminEmail ? email === config.adminEmail : !(await User.exists({ role: ROLES.ADMIN }));
  if (wantsAdmin) {
    try {
      return await User.create({
        name, email, passwordHash, role: ROLES.ADMIN, isBootstrapAdmin: config.adminEmail ? undefined : true,
      });
    } catch (err) {
      if (!(err.code === 11000 && err.keyPattern && err.keyPattern.isBootstrapAdmin)) throw err;
      // Someone else won the bootstrap race: continue as a normal user.
    }
  }
  return User.create({ name, email, passwordHash, role: ROLES.VIEWER });
}

exports.register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.validated.body;
  if (await User.exists({ email })) throw new AppError(409, 'EMAIL_TAKEN', 'Email is already registered');
  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
  let user;
  try {
    user = await createUser({ name, email, passwordHash });
  } catch (err) {
    if (err.code === 11000) throw new AppError(409, 'EMAIL_TAKEN', 'Email is already registered');
    throw err;
  }
  res.status(201).json({ data: { token: sign(user), user: user.toSafe() } });
});

exports.login = asyncHandler(async (req, res) => {
  const { email, password } = req.validated.body;
  const user = await User.findOne({ email });
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  res.json({ data: { token: sign(user), user: user.toSafe() } });
});

exports.me = asyncHandler(async (req, res) => {
  res.json({ data: { user: req.user } });
});
