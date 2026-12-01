'use strict';

const path = require('node:path');
const express = require('express');

function createFrontendRouter() {
  const router = express.Router();
  const directory = path.join(__dirname, '..', 'public', 'module3');
  const files = new Map([
    ['/', 'index.html'],
    ['/fees', 'fees.html'],
    ['/assets/styles.css', 'styles.css'],
    ['/assets/page.js', 'page.js'],
    ['/assets/api.js', 'api.js'],
    ['/assets/financial-core.js', 'financial-core.js'],
    ['/assets/renderers.js', 'renderers.js'],
    ['/assets/shell.js', 'shell.js'],
    ['/assets/financial.js', 'financial.js'],
    ['/assets/chat-interpret.js', 'chat-interpret.js'],
    ['/assets/chat-provider.js', 'chat-provider.js'],
    ['/assets/chat-ui.js', 'chat-ui.js'],
    ['/assets/chat-window.js', 'chat-window.js'],
    ['/assets/chat.css', 'chat.css']
  ]);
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
      response.sendFile(path.join(directory, file), error => {
        if (error) next(error);
      });
    });
  }
  return router;
}

module.exports = { createFrontendRouter };
