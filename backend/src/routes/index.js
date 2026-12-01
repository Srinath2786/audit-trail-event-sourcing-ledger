
const express = require('express');
const mongoose = require('mongoose');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');
const { AppError } = require('../utils/errors');
const { ROLES } = require('../utils/roles');
const s = require('../validation/schemas');
const auth = require('../controllers/authController');
const ship = require('../controllers/shipmentController');
const admin = require('../controllers/adminController');

const router = express.Router();
const { ADMIN, OPERATOR, VIEWER } = ROLES;

router.get('/health', (req, res) => res.json({
  status: 'ok',
  db: mongoose.connection.readyState === 1,
  time: new Date().toISOString(),
}));

// Public authentication routes
router.post('/auth/register', authLimiter, validate(s.register), auth.register);
router.post('/auth/login', authLimiter, validate(s.login), auth.login);

// Protected authentication route
router.get('/auth/me', authenticate, auth.me);

// Shipments
const shipments = express.Router();

shipments.use(authenticate);

shipments.param('id', (req, res, next, id) => (
  /^[a-f0-9-]{36}$/.test(id)
    ? next()
    : next(new AppError(404, 'NOT_FOUND', 'Shipment not found'))
));

shipments.get('/', authorize(ADMIN, OPERATOR, VIEWER), validate(s.listQuery, 'query'), ship.list);
shipments.post('/', authorize(ADMIN, OPERATOR), validate(s.createShipment), ship.create);
shipments.get('/:id', ship.get);
shipments.get('/:id/events', ship.events);
shipments.get('/:id/state', validate(s.stateQuery, 'query'), ship.state);
shipments.get('/:id/history', ship.history);
shipments.get('/:id/temperatures', ship.temperatures);
shipments.get('/:id/verify', ship.verify);
shipments.post('/:id/commands', authorize(ADMIN, OPERATOR), validate(s.command), ship.command);

router.use('/shipments', shipments);

// Analytics
router.get('/analytics/summary', authenticate, admin.analyticsSummary);

// Administration
router.get('/users', authenticate, authorize(ADMIN), admin.listUsers);
router.get('/users/:id', authenticate, authorize(ADMIN), admin.getUser);
router.patch('/users/:id/role', authenticate, authorize(ADMIN), validate(s.role), admin.setRole);
router.get('/admin/projection/status', authenticate, authorize(ADMIN), admin.projectionStatus);
router.post('/admin/projection/rebuild', authenticate, authorize(ADMIN), admin.projectionRebuild);

module.exports = router;
