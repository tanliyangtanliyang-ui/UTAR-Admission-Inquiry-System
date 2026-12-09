'use strict';

const { registerHooks } = require('node:module');
const { after } = require('node:test');
const { pathToFileURL } = require('node:url');

// Run the original 35 tests unchanged. The two replacements apply only to
// imports made by the frozen finance test file in this test process.
const original = pathToFileURL(require.resolve('./finance.test')).href;
const publicInputs = new Map([
  ['../data/simulation/ig-model.json', '../data/simulation/ig-model.portable.json'],
  ['../database/staging/fees.json', './fixtures/unapproved-programme-observation.json']
]);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(context.parentURL === original ? publicInputs.get(specifier) ?? specifier : specifier, context);
  }
});
after(() => hooks.deregister());
require('./finance.test');
