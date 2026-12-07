import { fileURLToPath } from 'node:url';
import express from 'express';
import mysql from 'mysql2/promise';
import { createRouter } from './api.js';

import { databaseOptions } from './database/config.js';

const app = express();
const db = mysql.createPool({ ...databaseOptions, database: 'utar_module4' });
app.use('/api/module4', createRouter(db));
app.use('/module4/bootstrap', express.static(fileURLToPath(new URL('./node_modules/bootstrap/dist/css/', import.meta.url))));
app.use('/module4', express.static(fileURLToPath(new URL('./public/', import.meta.url))));
app.get('/', (_req, res) => res.redirect('/module4/'));
app.listen(Number(process.env.PORT || 3004), '127.0.0.1', () => {
  console.log(`Module 4 is available at http://localhost:${process.env.PORT || 3004}/module4/`);
});