// Pure domain logic for the Shipment (container) aggregate. No database access here.
const { DomainError } = require('../utils/errors');

const EVENT_TYPES = Object.freeze({
  CONTAINER_CREATED: 'CONTAINER_CREATED',
  LOADED_ON_SHIP: 'LOADED_ON_SHIP',
  LOCATION_UPDATED: 'LOCATION_UPDATED',
  TEMPERATURE_RECORDED: 'TEMPERATURE_RECORDED',
  TEMPERATURE_SPIKE: 'TEMPERATURE_SPIKE',
  ARRIVED_AT_PORT: 'ARRIVED_AT_PORT',
  DELIVERY_COMPLETED: 'DELIVERY_COMPLETED',
  NOTE_ADDED: 'NOTE_ADDED',
});

const STATUS = Object.freeze({
  CREATED: 'CREATED',
  LOADED: 'LOADED',
  IN_TRANSIT: 'IN_TRANSIT',
  AT_PORT: 'AT_PORT',
  DELIVERED: 'DELIVERED',
});

const COMMAND_TYPES = Object.freeze([
  'CREATE_CONTAINER', 'LOAD_ON_SHIP', 'UPDATE_LOCATION',
  'RECORD_TEMPERATURE', 'ARRIVE_AT_PORT', 'COMPLETE_DELIVERY', 'ADD_NOTE',
]);

// state = f(events). Pure and deterministic, so replay always yields the same result.
function apply(state, event) {
  const p = event.payload || {};
  const iso = new Date(event.timestamp).toISOString();
  const next = { ...(state || {}), version: event.version, updatedAt: iso };

  switch (event.eventType) {
    case EVENT_TYPES.CONTAINER_CREATED:
      return {
        ...next,
        aggregateId: event.aggregateId,
        containerId: p.containerId,
        description: p.description || '',
        origin: p.origin,
        destination: p.destination,
        minTemp: p.minTemp,
        maxTemp: p.maxTemp,
        status: STATUS.CREATED,
        currentLocation: p.origin,
        vessel: null,
        lastTemperature: null,
        lastTemperatureAt: null,
        readingsCount: 0,
        spikeCount: 0,
        notesCount: 0,
        createdBy: event.actorId,
        createdAt: iso,
      };
    case EVENT_TYPES.LOADED_ON_SHIP:
      return { ...next, status: STATUS.LOADED, vessel: p.vessel };
    case EVENT_TYPES.LOCATION_UPDATED:
      return { ...next, status: STATUS.IN_TRANSIT, currentLocation: p.location };
    case EVENT_TYPES.TEMPERATURE_RECORDED:
      return { ...next, lastTemperature: p.temperature, lastTemperatureAt: iso, readingsCount: state.readingsCount + 1 };
    case EVENT_TYPES.TEMPERATURE_SPIKE:
      return {
        ...next, lastTemperature: p.temperature, lastTemperatureAt: iso,
        readingsCount: state.readingsCount + 1, spikeCount: state.spikeCount + 1,
      };
    case EVENT_TYPES.ARRIVED_AT_PORT:
      return { ...next, status: STATUS.AT_PORT, currentLocation: p.port };
    case EVENT_TYPES.DELIVERY_COMPLETED:
      return { ...next, status: STATUS.DELIVERED, currentLocation: state.destination };
    case EVENT_TYPES.NOTE_ADDED:
      return { ...next, notesCount: state.notesCount + 1 };
    default:
      throw new Error(`Unknown event type: ${event.eventType}`);
  }
}

function replay(events) {
  return events.reduce((state, e) => apply(state, e), null);
}

function must(condition, message, code) {
  if (!condition) throw new DomainError(message, code);
}

// Validates a command against current state and returns the event to append.
function decide(state, command) {
  const { type, payload = {} } = command;

  if (type === 'CREATE_CONTAINER') {
    must(!state, 'Container already exists', 'ALREADY_EXISTS');
    return { eventType: EVENT_TYPES.CONTAINER_CREATED, payload };
  }

  must(state, 'Container does not exist', 'NOT_FOUND');
  if (type === 'ADD_NOTE') return { eventType: EVENT_TYPES.NOTE_ADDED, payload };
  must(state.status !== STATUS.DELIVERED, 'Container has already been delivered; only notes can be added', 'ALREADY_DELIVERED');

  switch (type) {
    case 'LOAD_ON_SHIP':
      must(state.status === STATUS.CREATED, `Cannot load a container that is ${state.status}`);
      return { eventType: EVENT_TYPES.LOADED_ON_SHIP, payload };
    case 'UPDATE_LOCATION':
      must([STATUS.LOADED, STATUS.IN_TRANSIT].includes(state.status),
        `Location can only be updated while LOADED or IN_TRANSIT (currently ${state.status})`);
      return { eventType: EVENT_TYPES.LOCATION_UPDATED, payload };
    case 'RECORD_TEMPERATURE': {
      const t = payload.temperature;
      const high = t > state.maxTemp;
      const low = t < state.minTemp;
      if (high || low) {
        return {
          eventType: EVENT_TYPES.TEMPERATURE_SPIKE,
          payload: { ...payload, minTemp: state.minTemp, maxTemp: state.maxTemp, breach: high ? 'HIGH' : 'LOW' },
        };
      }
      return { eventType: EVENT_TYPES.TEMPERATURE_RECORDED, payload };
    }
    case 'ARRIVE_AT_PORT':
      must([STATUS.LOADED, STATUS.IN_TRANSIT].includes(state.status),
        `Cannot arrive at port from ${state.status}`);
      return { eventType: EVENT_TYPES.ARRIVED_AT_PORT, payload };
    case 'COMPLETE_DELIVERY':
      must(state.status === STATUS.AT_PORT, `Delivery requires AT_PORT status (currently ${state.status})`);
      return { eventType: EVENT_TYPES.DELIVERY_COMPLETED, payload };
    default:
      throw new DomainError(`Unknown command: ${type}`, 'UNKNOWN_COMMAND');
  }
}

module.exports = { EVENT_TYPES, STATUS, COMMAND_TYPES, apply, replay, decide };
