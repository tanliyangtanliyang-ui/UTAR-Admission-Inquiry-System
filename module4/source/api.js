import { Router } from 'express';

class InvalidInput extends Error {}

function input(query, key) {
  const value = query[key];
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > 200) throw new InvalidInput(`Invalid ${key}.`);
  return value.trim();
}

function addTextSearch(conditions, params, fields, text) {
  if (!text) return;
  conditions.push('(' + fields.map(field => `LOCATE(?, ${field}) > 0`).join(' OR ') + ')');
  params.push(...fields.map(() => text));
}

const studentTables = {
  clubs: ['clubs', 'name', 'description'],
  events: ['events', 'name', 'description'],
  international: ['contacts', 'name', 'description'],
  faqs: ['faqs', 'question', 'answer'],
  contacts: ['contacts', 'name', 'description']
};

export function createRouter(db) {
  const router = Router();
  const query = async (sql, params = []) => (await db.execute(sql, params))[0];
  const publicAccommodation = `id, name, room_type, monthly_rent, is_starting_price, rent_from, rent_to, distance_km,
    amenities, source_url, checked_on,
    (SELECT description FROM accommodation_details WHERE id = accommodation.id) AS description,
    (SELECT brochure_url FROM accommodation_details WHERE id = accommodation.id) AS brochure_url`;

  router.get('/facilities', async (req, res) => {
    const conditions = ['1=1'];
    const params = [];
    const category = input(req.query, 'category');
    if (category) {
      conditions.push('category = ?');
      params.push(category);
    }
    addTextSearch(conditions, params, ['name', 'description', 'category'], input(req.query, 'q'));
    res.json(await query(`SELECT * FROM facilities WHERE ${conditions.join(' AND ')} ORDER BY id`, params));
  });

  router.get('/accommodation', async (req, res) => {
    const conditions = ['1=1'];
    const params = [];
    for (const [key, column] of [['budget', 'monthly_rent'], ['distance', 'distance_km']]) {
      const value = input(req.query, key);
      if (!value) continue;
      if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) > 100000) {
        throw new InvalidInput(`Enter a valid non-negative ${key}.`);
      }
      conditions.push(`${column} <= ?`);
      params.push(Number(value));
    }
    const room = input(req.query, 'roomType');
    if (room) {
      if (!['Single', 'Twin', 'Shared', 'Studio'].includes(room)) throw new InvalidInput('Unknown room type.');
      conditions.push('room_type = ?');
      params.push(room);
    }
    const amenities = input(req.query, 'amenities');
    for (const amenity of new Set(amenities ? amenities.split(',').map(value => value.trim()) : [])) {
      if (!['Wi-Fi', 'Private bathroom', 'Air conditioning', 'Laundry', 'Shuttle', 'Security', 'Pool'].includes(amenity)) {
        throw new InvalidInput('Unknown amenity.');
      }
      conditions.push('JSON_CONTAINS(amenities, JSON_QUOTE(?))');
      params.push(amenity);
    }
    res.json(await query(`SELECT ${publicAccommodation} FROM accommodation
      WHERE ${conditions.join(' AND ')} ORDER BY distance_km, id`, params));
  });

  router.get('/accommodation/compare', async (req, res) => {
    const ids = [...new Set(input(req.query, 'ids').split(','))];
    if (ids.length < 2 || ids.length > 20 || ids.some(id => !/^[1-9]\d{0,8}$/.test(id))) {
      throw new InvalidInput('Select between 2 and 20 distinct accommodation options.');
    }
    const rows = await query(`SELECT ${publicAccommodation} FROM accommodation
      WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
    if (rows.length !== ids.length) return res.status(404).json({ error: 'A selected option could not be found.' });
    res.json(ids.map(id => rows.find(row => String(row.id) === id)));
  });

  router.get('/student-life', async (req, res) => {
    const type = input(req.query, 'type');
    const category = input(req.query, 'category');
    const keyword = input(req.query, 'q');
    if (!Object.hasOwn(studentTables, type)) throw new InvalidInput('Select a student life information type.');
    const [table, title, detail] = studentTables[type];
    const conditions = ['1=1'];
    const params = [];
    if (category || type === 'international') {
      conditions.push('category = ?');
      params.push(type === 'international' ? 'International support' : category);
    }
    addTextSearch(conditions, params, [title, detail], keyword);
    const order = type === 'clubs' ? 'name, id' : 'id';
    res.json(await query(`SELECT * FROM ${table} WHERE ${conditions.join(' AND ')} ORDER BY ${order}`, params));
  });

  router.use((error, _req, res, _next) => {
    if (error instanceof InvalidInput) return res.status(400).json({ error: error.message });
    console.error('Module 4 database request failed:', error.code || error.message);
    res.status(503).json({ error: 'Campus information is temporarily unavailable. Please try again.' });
  });
  return router;
}
