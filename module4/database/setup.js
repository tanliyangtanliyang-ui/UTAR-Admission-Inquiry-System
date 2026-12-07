import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';

import { databaseOptions } from './config.js';

const connection = await mysql.createConnection(databaseOptions);

const columns = {
  facilities: 'id,name,category,description,photo_url,tour_url,source_url',
  accommodation: 'id,name,room_type,monthly_rent,is_starting_price,rent_from,rent_to,distance_km,amenities,source_url',
  clubs: 'id,name,category,description,source_url',
  events: 'id,name,category,description,source_url',
  contacts: 'id,name,category,description,email,phone,source_url',
  faqs: 'id,question,category,answer,source_url'
};

try {
  await connection.query('CREATE DATABASE IF NOT EXISTS utar_module4 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci');
  await connection.changeUser({ database: 'utar_module4' });
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  for (const statement of schema.split(';').map(text => text.trim()).filter(Boolean)) {
    await connection.query(statement);
  }
  const data = JSON.parse(await readFile(new URL('./seed.json', import.meta.url), 'utf8'));
  await connection.beginTransaction();
  for (const [table, fields] of Object.entries(columns)) {
    for (const row of data[table]) {
      const placeholders = row.map(() => '?').join(',');
      await connection.execute(
        `INSERT INTO ${table} (${fields},checked_on) VALUES (${placeholders},?)
         ON DUPLICATE KEY UPDATE id=id`,
        [...row, '2026-12-07']
      );
    }
  }
  // Bring the three original club cards into the expanded catalogue.
  const originalClubCategories = new Map([[1, "Academic"], [2, "Culture"], [3, "Creative arts"]]);
  for (const [id, name, category, description, url] of data.clubs) {
    if (!originalClubCategories.has(id)) continue;
    await connection.execute(
      `UPDATE clubs SET name = ?, category = ?, description = ?, source_url = ?
       WHERE id = ? AND category = ? AND name IN (?, ?)`,
      [name, category, description, url, id, originalClubCategories.get(id), name,
        id === 3 ? "Arts and Crafts Club" : name]
    );
  }
  // Replace the original campus-wide links on existing facility cards.
  const campusPage = 'https://study.utar.edu.my/Kampar-Campus.php';
  const campusTour = 'https://study.utar.edu.my/virtual-campus-tour.php';
  for (const [id, name, , , , , url] of data.facilities) {
    if (id < 1 || id > 5) continue;
    await connection.execute(
      'UPDATE facilities SET source_url = ? WHERE id = ? AND name = ? AND source_url = ?',
      [url, id, name, campusPage]
    );
    await connection.execute(
      'UPDATE facilities SET tour_url = NULL WHERE id = ? AND name = ? AND tour_url = ?',
      [id, name, campusTour]
    );
  }
  // Refresh the three original FAQ answers when the starter copy is still in use.
  const originalFaqAnswers = new Map([[1,"Use the DSA accommodation directory to find nearby properties. Ask individual providers to confirm current rates and room availability."],[2,"Report campus safety concerns to the Department of Safety and Security. The campus safety page lists the current reporting channels."],[3,"The DSA FAQ directs students to the Department of Safety and Security to report a lost item."]]);
  for (const [id, question, , answer, url] of data.faqs) {
    if (!originalFaqAnswers.has(id)) continue;
    await connection.execute(
      "UPDATE faqs SET answer = ?, source_url = ? WHERE id = ? AND question = ? AND answer = ?",
      [answer, url, id, question, originalFaqAnswers.get(id)]
    );
  }
  // Expand the original contact cards while preserving edited rows.
  const originalContacts = [[1,"Department of Student Affairs","Ask about accommodation resources, campus activities, orientation and student services."],[2,"Department of International Student Services","Ask for support with arriving, enrolling and settling in at UTAR."],[3,"Department of Safety and Security","Contact campus security to report a campus safety issue."]];
  for (const [id, name, oldDescription] of originalContacts) {
    const [, , , description, email, phone, url] = data.contacts.find(row => row[0] === id);
    await connection.execute(
      "UPDATE contacts SET description = ?, email = ?, phone = ?, source_url = ? WHERE id = ? AND name = ? AND description = ?",
      [description, email, phone, url, id, name, oldDescription]
    );
  }
  const libraryContact = data.contacts.find(row => row[0] === 12);
  await connection.execute("UPDATE contacts SET phone = ? WHERE id = ? AND name = ? AND phone = ?",
    [libraryContact[5], 12, libraryContact[1], "+60 5 468 8888 ext. 2539\n+60 5 468 8888 ext. 2270\n+60 11 1053 7760"]);
  for (const row of data.accommodation_details) {
    await connection.execute('INSERT INTO accommodation_details (id, description, brochure_url) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE id=id', row);
  }
  await connection.commit();
  console.log('Module 4 database is ready.');
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  await connection.end();
}
