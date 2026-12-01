class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

class ConcurrencyError extends AppError {
  constructor(expected, actual) {
    super(409, 'VERSION_CONFLICT',
      `Version conflict: command expected version ${expected} but the shipment is at version ${actual}. Reload and retry.`,
      { expectedVersion: expected, actualVersion: actual });
  }
}

class DomainError extends AppError {
  constructor(message, code = 'RULE_VIOLATION') {
    super(422, code, message);
  }
}

module.exports = { AppError, ConcurrencyError, DomainError };
