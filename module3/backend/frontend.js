'use strict';

const express = require('express');
const { root, routes } = require('../config/frontend-assets');

function createFrontendRouter() {
  const router = express.Router();
  // Physical organization is independent of the stable public HTTP filenames.
  const files = new Map(Object.entries(routes));
  router.use((_request, response, next) => {
    response.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'"
    });
    next();
  });
  for (const [route, file] of files) {
    router.get(route, (_request, response, next) => {
      response.sendFile(file, { root }, error => {
        if (error) next(error);
      });
    });
  }
  return router;
}

module.exports = { createFrontendRouter };
