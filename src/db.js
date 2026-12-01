// Database connection + a tiny "SQL recorder" so the UI can show every query live.
//
// For the code walkthrough you only need one function from this file:
//     query(sql, params)   -> runs SQL on Postgres (like pool.query)
//
// Everything else here is demo plumbing for the on-screen SQL log.
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { AsyncLocalStorage } from 'node:async_hooks';

// Optional .env (see .env.example). Defaults to the docker-compose database.
try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env: use defaults */ }

export const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ?? 'postgres://demo:demo@localhost:5435/polymorphic_demo',
});

// ---------------------------------------------------------------------------
// query(): run SQL. If we're inside recordSql(), also write it to the SQL log.
//   opts.client  run on a specific connection (used by the race scenario)
// ---------------------------------------------------------------------------
const recorder = new AsyncLocalStorage();

export async function query(sql, params = [], opts = {}) {
  const store = recorder.getStore();
  // e.g. 'POLY', or 'POLY · A' when run on connection A of the race scenario
  const actor = [store?.actor, opts.client?.label].filter(Boolean).join(' · ');
  const entry = { actor, sql: sql.trim(), params, ok: true };
  const started = performance.now();
  try {
    const result = await (opts.client ?? pool).query(sql, params);
    entry.rowCount = result.rowCount;
    return result;
  } catch (err) {
    entry.ok = false;
    entry.error = { code: err.code, message: err.message, detail: err.detail };
    throw err;
  } finally {
    entry.ms = +(performance.now() - started).toFixed(1);
    store?.log.push(entry);
  }
}

// Same as query(), but a failure is expected: returns null instead of throwing.
export async function tryQuery(sql, params, opts) {
  try { return await query(sql, params, opts); } catch { return null; }
}

// Collect every query run inside fn().  -> { result, log }
export async function recordSql(fn) {
  const store = { log: [], actor: '' };
  const result = await recorder.run(store, fn);
  return { result, log: store.log };
}

// Label the queries run inside fn() (e.g. 'POLY' or 'SEPARATE') in the SQL log.
export function as(actor, fn) {
  const store = recorder.getStore();
  return store ? recorder.run({ ...store, actor }, fn) : fn();
}

// Add a plain-text line to the SQL log.
export function note(text) {
  const store = recorder.getStore();
  store?.log.push({ actor: store.actor, note: text });
}

export async function resetDatabase() {
  const dir = new URL('../db/', import.meta.url);
  await pool.query(await readFile(new URL('schema.sql', dir), 'utf8'));
  await pool.query(await readFile(new URL('seed.sql', dir), 'utf8'));
}
