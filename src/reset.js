import { pool, resetDatabase } from './db.js';

await resetDatabase();
console.log('Schema + seed applied.');
await pool.end();
