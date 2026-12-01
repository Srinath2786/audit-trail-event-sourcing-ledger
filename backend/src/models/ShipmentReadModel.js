// Read model (query side). Derived from events by the projection; never written by commands.
const mongoose = require('mongoose');
const { STATUS } = require('../domain/shipment');

const schema = new mongoose.Schema({
  aggregateId: { type: String, required: true, unique: true },
  containerId: { type: String, required: true, index: true },
  description: String,
  origin: String,
  destination: String,
  currentLocation: String,
  vessel: String,
  status: { type: String, enum: Object.values(STATUS), index: true },
  minTemp: Number,
  maxTemp: Number,
  lastTemperature: Number,
  lastTemperatureAt: Date,
  readingsCount: Number,
  spikeCount: Number,
  notesCount: Number,
  version: { type: Number, required: true },
  createdBy: String,
  createdAt: Date,
  updatedAt: Date,
}, { versionKey: false, collection: 'shipment_read_models' });

schema.index({ updatedAt: -1 });
schema.index({ createdAt: -1 });

module.exports = mongoose.model('ShipmentReadModel', schema);
