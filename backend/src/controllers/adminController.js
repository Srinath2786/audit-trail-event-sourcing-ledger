const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { AppError } = require('../utils/errors');
const projection = require('../services/projectionService');
const queries = require('../services/queryService');

exports.listUsers = asyncHandler(async (req, res) => {
  const users = await User.find().sort({ createdAt: 1 });
  res.json({ data: users.map((u) => u.toSafe()) });
});

exports.getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found');
  res.json({ data: user.toSafe() });
});

exports.setRole = asyncHandler(async (req, res) => {
  if (req.params.id === req.user.id) throw new AppError(400, 'SELF_CHANGE', 'You cannot change your own role');
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError(404, 'NOT_FOUND', 'User not found');
  user.role = req.validated.body.role;
  await user.save();
  res.json({ data: user.toSafe() });
});

exports.projectionStatus = asyncHandler(async (req, res) => {
  res.json({ data: await projection.status() });
});

exports.projectionRebuild = asyncHandler(async (req, res) => {
  res.json({ data: await projection.rebuildAll() });
});

exports.analyticsSummary = asyncHandler(async (req, res) => {
  res.json({ data: await queries.analyticsSummary() });
});
