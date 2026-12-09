'use strict';

const express = require('express');
const { createModuleRouter } = require('./api/router');
const { createAdminRouter } = require('./admin/router');
const { ApiError } = require('./api/validation');
const { createFrontendRouter } = require('./frontend');
const { createAcademicReferenceRouter } = require('./academic-reference');
const { createBudgetRouter } = require('./api/budget');

function setResponseHeaders(response) {
  response.set('Cache-Control', 'no-store');
  response.set('X-Content-Type-Options', 'nosniff');
}

function notFound(_request, response) {
  setResponseHeaders(response);
  response.status(404).json({ error: { code: 'NOT_FOUND', message: 'The requested endpoint is unavailable.' } });
}

function createModule3Router({ admin, officialReader, budgetPlanner } = {}) {
  const router = express.Router();
  router.use((request, response, next) => {
    setResponseHeaders(response);
    if (request.originalUrl.length > 4096) return next(new ApiError(413, 'REQUEST_TOO_LARGE', 'The request exceeds the size limit.'));
    return next();
  });
  router.use('/reference', createAcademicReferenceRouter());
  router.use('/reference', createBudgetRouter({plan:budgetPlanner}));
  router.use('/admin', createAdminRouter(admin));
  router.use(createModuleRouter(officialReader));
  router.use(notFound);

  router.use((error, _request, response, _next) => {
    if (response.headersSent) return _next(error);
    if (error instanceof ApiError) {
      return response.status(error.status).json({ error: { code: error.code, message: error.message } });
    }
    if (error.type === 'entity.too.large') {
      return response.status(413).json({
        error: { code: 'REQUEST_TOO_LARGE', message: 'The request exceeds the size limit.' },
      });
    }
    if (error.type === 'entity.parse.failed' || error.type === 'request.size.invalid' || error.type === 'request.aborted' || error instanceof URIError) {
      return response.status(400).json({
        error: { code: 'INVALID_JSON', message: 'The request must contain valid JSON.' },
      });
    }
    if (['charset.unsupported', 'encoding.unsupported'].includes(error.type)) {
      return response.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Use uncompressed UTF-8 JSON.' } });
    }
    console.error('Module 3 request failed.');
    return response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' },
    });
  });

  return router;
}

function createApp(options) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api/module3', createModule3Router(options));
  app.use('/module3', createFrontendRouter());
  app.use(notFound);
  return app;
}

module.exports = { createApp, createModule3Router };
