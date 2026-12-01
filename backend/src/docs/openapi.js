const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const ok = (description, schema) => ({ description, content: { 'application/json': { schema } } });
const secured = [{ bearerAuth: [] }];
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const errs = { 400: { description: 'Validation error' }, 401: { description: 'Not authenticated' }, 403: { description: 'Forbidden' }, 404: { description: 'Not found' } };

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'Audit Trail API',
    version: '1.0.0',
    description: 'Event-sourced inventory & logistics ledger. Commands append immutable, hash-chained events; queries read projections or replay events. All responses are `{ data }` or `{ error: { code, message } }`.',
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Command: {
        type: 'object', required: ['type', 'expectedVersion', 'payload'],
        properties: {
          type: { type: 'string', enum: ['LOAD_ON_SHIP', 'UPDATE_LOCATION', 'RECORD_TEMPERATURE', 'ARRIVE_AT_PORT', 'COMPLETE_DELIVERY', 'ADD_NOTE'] },
          expectedVersion: { type: 'integer', description: 'Current aggregate version the client saw. Mismatch returns 409.' },
          payload: { type: 'object', example: { temperature: 4.5, sensorId: 'S-01' } },
        },
      },
      Event: {
        type: 'object',
        properties: {
          eventId: { type: 'string' }, aggregateId: { type: 'string' }, version: { type: 'integer' },
          eventType: { type: 'string' }, payload: { type: 'object' }, timestamp: { type: 'string', format: 'date-time' },
          actor: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
          prevHash: { type: 'string' }, hash: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/api/health': { get: { summary: 'Health check', responses: { 200: { description: 'OK' } } } },
    '/api/auth/register': { post: { summary: 'Register (first user, or ADMIN_EMAIL, becomes ADMIN; others VIEWER)', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['name', 'email', 'password'], properties: { name: { type: 'string' }, email: { type: 'string' }, password: { type: 'string', minLength: 8 } } } } } }, responses: { 201: { description: 'Token + user' }, 409: { description: 'Email taken' } } } },
    '/api/auth/login': { post: { summary: 'Login', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } } } } }, responses: { 200: { description: 'Token + user' }, 401: { description: 'Invalid credentials' } } } },
    '/api/auth/me': { get: { summary: 'Current user', security: secured, responses: { 200: { description: 'User' }, 401: errs[401] } } },
    '/api/shipments': {
      get: { summary: 'List shipments (read model)', security: secured, parameters: ['q', 'status', 'from', 'to', 'page', 'limit', 'sort', 'order'].map((n) => ({ name: n, in: 'query', schema: { type: 'string' } })), responses: { 200: { description: 'Paginated shipments' } } },
      post: { summary: 'Create shipment (CONTAINER_CREATED). Operator/Admin. Supports Idempotency-Key header.', security: secured, requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['origin', 'destination'], properties: { description: { type: 'string' }, origin: { type: 'string' }, destination: { type: 'string' }, minTemp: { type: 'number', default: 2 }, maxTemp: { type: 'number', default: 8 } } } } } }, responses: { 201: { description: 'Created event + state' }, ...errs } },
    },
    '/api/shipments/{id}': { get: { summary: 'Shipment details', security: secured, parameters: [idParam], responses: { 200: { description: 'Shipment' }, 404: errs[404] } } },
    '/api/shipments/{id}/events': { get: { summary: 'Forensic timeline: every event in order', security: secured, parameters: [idParam], responses: { 200: ok('Events', { type: 'object', properties: { data: { type: 'array', items: ref('Event') } } }) } } },
    '/api/shipments/{id}/state': { get: { summary: 'Reconstruct historical state by replaying events up to `at` (or `version`)', security: secured, parameters: [idParam, { name: 'at', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'version', in: 'query', schema: { type: 'integer' } }], responses: { 200: { description: 'Reconstructed state' } } } },
    '/api/shipments/{id}/history': { get: { summary: 'State after every event (powers the time-travel slider)', security: secured, parameters: [idParam], responses: { 200: { description: 'Snapshots' } } } },
    '/api/shipments/{id}/temperatures': { get: { summary: 'Sensor readings, thresholds and stats', security: secured, parameters: [idParam], responses: { 200: { description: 'Temperature series' } } } },
    '/api/shipments/{id}/verify': { get: { summary: 'Verify the hash chain of the event history', security: secured, parameters: [idParam], responses: { 200: { description: '{ valid, eventsChecked, brokenAtVersion? }' } } } },
    '/api/shipments/{id}/commands': { post: { summary: 'Execute a command (optimistic concurrency via expectedVersion). Operator/Admin. Supports Idempotency-Key header.', security: secured, parameters: [idParam], requestBody: { content: { 'application/json': { schema: ref('Command') } } }, responses: { 201: { description: 'Appended event + new state' }, 409: { description: 'Version conflict' }, 422: { description: 'Business rule violated' }, ...errs } } },
    '/api/analytics/summary': { get: { summary: 'Dashboard analytics', security: secured, responses: { 200: { description: 'Status counts, events per day, temperature alerts, recent events' } } } },
    '/api/users': { get: { summary: 'List users (Admin)', security: secured, responses: { 200: { description: 'Users' } } } },
    '/api/users/{id}': { get: { summary: 'Get user (Admin)', security: secured, parameters: [idParam], responses: { 200: { description: 'User' } } } },
    '/api/users/{id}/role': { patch: { summary: 'Change a user role (Admin)', security: secured, parameters: [idParam], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { role: { type: 'string', enum: ['ADMIN', 'OPERATOR', 'VIEWER'] } } } } } }, responses: { 200: { description: 'Updated user' } } } },
    '/api/admin/projection/status': { get: { summary: 'Projection checkpoint and consistency check (Admin)', security: secured, responses: { 200: { description: 'Status' } } } },
    '/api/admin/projection/rebuild': { post: { summary: 'Rebuild the read model from the event store (Admin)', security: secured, responses: { 200: { description: 'Rebuilt count' } } } },
  },
};
