/* Database layer (block 5). SQLite by default (built into Node, no install); MySQL when DB_HOST is set.
   Every function is async so the same code works with both databases. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MYSQL = () => Boolean(process.env.DB_HOST);
let conn = null;      // opened on first use, so tests can set DB_FILE before that

async function connect() {
  if (conn) return conn;
  if (MYSQL()) {
    const mysql = await import("mysql2/promise");
    conn = { mysql: mysql.createPool({
      host: process.env.DB_HOST, user: process.env.DB_USER || "root", password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "admission", dateStrings: true }) };
  } else {
    const { DatabaseSync } = await import("node:sqlite");
    conn = { sqlite: new DatabaseSync(process.env.DB_FILE || path.join(HERE, "module2.db")) };
  }
  return conn;
}

const clean = args => args.map(a => (a === undefined ? null : a));

export async function query(sql, args = []) {
  const c = await connect();
  if (c.mysql) { const [rows] = await c.mysql.query(sql, clean(args)); return rows.map(r => ({ ...r })); }
  return c.sqlite.prepare(sql).all(...clean(args)).map(r => ({ ...r }));
}

/** Runs one statement and returns the number of rows it changed. */
export async function execute(sql, args = []) {
  const c = await connect();
  if (c.mysql) { const [res] = await c.mysql.query(sql, clean(args)); return res.affectedRows; }
  return Number(c.sqlite.prepare(sql).run(...clean(args)).changes);
}

export async function executeMany(sql, rows) {
  const c = await connect();
  if (c.mysql) {
    const cx = await c.mysql.getConnection();
    try { await cx.beginTransaction(); for (const r of rows) await cx.query(sql, clean(r)); await cx.commit(); }
    catch (e) { await cx.rollback(); throw e; }
    finally { cx.release(); }
    return;
  }
  const st = c.sqlite.prepare(sql);
  c.sqlite.exec("BEGIN");
  try { for (const r of rows) st.run(...clean(r)); c.sqlite.exec("COMMIT"); }
  catch (e) { c.sqlite.exec("ROLLBACK"); throw e; }
}

export async function initSchema() {
  let ddl = fs.readFileSync(path.join(HERE, "schema.sql"), "utf8").replace(/^﻿/, "");
  if (!MYSQL()) ddl = ddl.replaceAll("INT PRIMARY KEY AUTO_INCREMENT", "INTEGER PRIMARY KEY AUTOINCREMENT");
  for (const stmt of ddl.split(";").filter(s => s.trim())) {
    try { await execute(stmt); }
    catch (e) {   // CREATE INDEX has no IF NOT EXISTS in MySQL: ignore "already exists"
      const m = String(e.message).toLowerCase();
      if (!stmt.toUpperCase().includes("CREATE INDEX") || (!m.includes("exist") && !m.includes("duplicate"))) throw e;
    }
  }
}

export async function dropAll() {
  for (const t of ["requirement", "application_step", "key_date", "document", "unanswered", "programme", "qualification"])
    await execute(`DROP TABLE IF EXISTS ${t}`);
}

export async function close() {
  if (!conn) return;
  if (conn.mysql) await conn.mysql.end(); else conn.sqlite.close();
  conn = null;
}
