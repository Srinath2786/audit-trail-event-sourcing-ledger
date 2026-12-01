const mongoose = require('mongoose');

const Counter = mongoose.model('Counter', new mongoose.Schema({
  _id: String,
  value: { type: Number, default: 0 },
}, { versionKey: false }));

// Global, monotonically increasing sequence used to order events for projection checkpoints.
async function nextSeq(name = 'events') {
  const doc = await Counter.findOneAndUpdate({ _id: name }, { $inc: { value: 1 } }, { new: true, upsert: true });
  return doc.value;
}

module.exports = { Counter, nextSeq };
