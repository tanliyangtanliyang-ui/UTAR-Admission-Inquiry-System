'use strict';
// Reads the INSERT rows of a MySQL/phpMyAdmin dump into plain objects, so Module 5 can use
// utar_admission_chatbot_m5.sql directly without a running MySQL/XAMPP server.
// Supports the dump's syntax: INSERT INTO `table` (`col`, ...) VALUES (...), (...);
// with 'quoted strings' ('' and backslash escapes), NULL and numbers. Comments and DDL are ignored.

function parseValues(text, start) {
  const rows = [];
  let i = start;
  const n = text.length;
  const skipSpace = () => { while (i < n && /\s/.test(text[i])) i++; };
  for (;;) {
    skipSpace();
    if (text[i] === ';') return { rows, end: i + 1 };
    if (text[i] === ',') { i++; continue; }
    if (text[i] !== '(') throw new Error(`Unexpected character in VALUES at offset ${i}`);
    i++;
    const row = [];
    for (;;) {
      skipSpace();
      if (text[i] === "'") {
        i++;
        let value = '';
        for (;;) {
          if (i >= n) throw new Error('Unterminated string in SQL file');
          const c = text[i];
          if (c === "'" && text[i + 1] === "'") { value += "'"; i += 2; continue; }
          if (c === '\\') {
            const e = text[i + 1];
            value += { n: '\n', r: '\r', t: '\t', 0: '\0' }[e] ?? e;
            i += 2;
            continue;
          }
          if (c === "'") { i++; break; }
          value += c;
          i++;
        }
        row.push(value);
      } else {
        const m = /^[^,)\s]+/.exec(text.slice(i, i + 64));
        if (!m) throw new Error(`Unexpected value in SQL file at offset ${i}`);
        const token = m[0];
        i += token.length;
        row.push(/^null$/i.test(token) ? null : /^-?\d+(\.\d+)?$/.test(token) ? Number(token) : token);
      }
      skipSpace();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === ')') { i++; break; }
      throw new Error(`Unexpected character in row at offset ${i}`);
    }
    rows.push(row);
  }
}

function readSqlTables(text) {
  const tables = {};
  const insert = /INSERT\s+INTO\s+`?(\w+)`?\s*\(([^)]*)\)\s*VALUES\s*/gi;
  let m;
  while ((m = insert.exec(text))) {
    const columns = m[2].split(',').map((c) => c.trim().replace(/`/g, ''));
    const { rows, end } = parseValues(text, insert.lastIndex);
    insert.lastIndex = end;
    for (const r of rows) if (r.length !== columns.length) throw new Error(`Column count mismatch in ${m[1]}`);
    (tables[m[1]] ||= []).push(...rows.map((r) => Object.fromEntries(columns.map((c, k) => [c, r[k]]))));
  }
  return tables;
}

module.exports = { readSqlTables };
