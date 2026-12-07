import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import express from 'express';
import { createRouter } from './api.js';

let server;
let root;
let lastQuery;
const database = {
  async execute(sql, params) {
    lastQuery = { sql, params };
    if (sql.includes('WHERE id IN')) return [[{ id: 1 }, { id: 2 }]];
    return [[]];
  }
};

before(async () => {
  const app = express();
  app.use('/api/module4', createRouter(database));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  root = `http://127.0.0.1:${server.address().port}/api/module4`;
});

after(() => new Promise(resolve => server.close(resolve)));

test('facility keyword and category both reach the query', async () => {
  const response = await fetch(root + '/facilities?category=Library&q=study');
  assert.deepEqual(await response.json(), []);
  assert.match(lastQuery.sql, /category = \? AND \(LOCATE/);
  assert.deepEqual(lastQuery.params, ['Library', 'study', 'study', 'study']);
});

test('accommodation combines all supplied criteria with bound values', async () => {
  const params = new URLSearchParams({
    budget: '350', distance: '3', roomType: 'Single', amenities: 'Wi-Fi,Private bathroom'
  });
  const response = await fetch(root + '/accommodation?' + params);
  assert.equal(response.status, 200);
  assert.match(lastQuery.sql, /monthly_rent <= \? AND distance_km <= \? AND room_type = \? AND JSON_CONTAINS/);
  assert.deepEqual(lastQuery.params, [350, 3, 'Single', 'Wi-Fi', 'Private bathroom']);
});

test('negative budget and invalid room type are rejected', async () => {
  for (const query of ['budget=-1', 'roomType=unknown']) {
    const response = await fetch(root + '/accommodation?' + query);
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }
});

test('comparison rejects duplicate-only selections and preserves selected order', async () => {
  const invalid = await fetch(root + '/accommodation/compare?ids=1,1');
  assert.equal(invalid.status, 400);
  await invalid.json();
  const valid = await fetch(root + '/accommodation/compare?ids=2,1');
  assert.deepEqual(await valid.json(), [{ id: 2 }, { id: 1 }]);
});

test('FAQ category and keyword reach the FAQ table', async () => {
  const response = await fetch(root + '/student-life?type=faqs&category=Campus+safety&q=report');
  assert.equal(response.status, 200);
  await response.json();
  assert.match(lastQuery.sql, /FROM faqs/);
  assert.deepEqual(lastQuery.params, ['Campus safety', 'report', 'report']);
});
