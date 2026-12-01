const { z } = require('zod');
const { STATUS } = require('../domain/shipment');
const { ROLES } = require('../utils/roles');

const text = (min, max) => z.string().trim().min(min).max(max);

const register = z.object({
  name: text(2, 80),
  email: z.string().trim().email().max(120).toLowerCase(),
  password: z.string().min(8).max(128)
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/[0-9]/, 'Password must contain a number'),
}).strict();

const login = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1).max(128),
}).strict();

const createShipment = z.object({
  description: text(0, 300).optional(),
  origin: text(2, 100),
  destination: text(2, 100),
  minTemp: z.number().min(-100).max(100).default(2),
  maxTemp: z.number().min(-100).max(100).default(8),
}).strict().refine((v) => v.minTemp < v.maxTemp, { message: 'minTemp must be lower than maxTemp', path: ['minTemp'] });

const cmd = (type, payload) => z.object({
  type: z.literal(type),
  expectedVersion: z.number().int().min(0),
  payload,
}).strict();

const command = z.discriminatedUnion('type', [
  cmd('LOAD_ON_SHIP', z.object({ vessel: text(2, 80) }).strict()),
  cmd('UPDATE_LOCATION', z.object({ location: text(2, 120) }).strict()),
  cmd('RECORD_TEMPERATURE', z.object({ temperature: z.number().min(-100).max(100), sensorId: text(1, 40).optional() }).strict()),
  cmd('ARRIVE_AT_PORT', z.object({ port: text(2, 120) }).strict()),
  cmd('COMPLETE_DELIVERY', z.object({ receivedBy: text(2, 80) }).strict()),
  cmd('ADD_NOTE', z.object({ note: text(1, 500) }).strict()),
]);

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.nativeEnum(STATUS).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  sort: z.enum(['updatedAt', 'createdAt', 'containerId']).default('updatedAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

const stateQuery = z.object({
  at: z.coerce.date().optional(),
  version: z.coerce.number().int().min(1).optional(),
});

const role = z.object({ role: z.nativeEnum(ROLES) }).strict();

module.exports = { register, login, createShipment, command, listQuery, stateQuery, role };
