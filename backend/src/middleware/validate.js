// validate(schema, 'body' | 'query') -> req.validated[source]
module.exports = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) return next(result.error);
  req.validated = req.validated || {};
  req.validated[source] = result.data;
  return next();
};
