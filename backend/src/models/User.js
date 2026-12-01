const mongoose = require('mongoose');
const { ROLES } = require('../utils/roles');

const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: Object.values(ROLES), default: ROLES.VIEWER },
  // Set to true on exactly one user: the first admin. The partial unique index below makes the
  // database itself guarantee that, even when several people register at the same instant.
  isBootstrapAdmin: { type: Boolean },
}, { timestamps: true });

schema.index({ isBootstrapAdmin: 1 }, { unique: true, partialFilterExpression: { isBootstrapAdmin: true } });

schema.methods.toSafe = function toSafe() {
  return { id: this.id, name: this.name, email: this.email, role: this.role, createdAt: this.createdAt };
};

module.exports = mongoose.model('User', schema);
