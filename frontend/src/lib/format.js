export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
export const fmtShortDay = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

export const STATUS_LABEL = { CREATED: 'Created', LOADED: 'Loaded', IN_TRANSIT: 'In transit', AT_PORT: 'At port', DELIVERED: 'Delivered' };
export const STATUS_COLOR = { CREATED: '#94a3b8', LOADED: '#a78bfa', IN_TRANSIT: '#3b82f6', AT_PORT: '#f59e0b', DELIVERED: '#22c55e' };

export const EVENT_LABEL = {
  CONTAINER_CREATED: 'Container created',
  LOADED_ON_SHIP: 'Loaded on ship',
  LOCATION_UPDATED: 'Location updated',
  TEMPERATURE_RECORDED: 'Temperature recorded',
  TEMPERATURE_SPIKE: 'Temperature spike',
  ARRIVED_AT_PORT: 'Arrived at port',
  DELIVERY_COMPLETED: 'Delivery completed',
  NOTE_ADDED: 'Note added',
};
