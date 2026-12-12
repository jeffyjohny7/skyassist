// npm run seed  ->  applies migrations, then wipes and refills the demo data (flights are always "today").
import { readFile } from 'node:fs/promises';
import { pool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { logger } from '../src/logger.js';

await migrate(pool, logger);
const sql = await readFile(new URL('../seed/seed.sql', import.meta.url), 'utf8');
await pool.query(sql);
const { rows } = await pool.query('SELECT flight_no, origin, destination, seats_open FROM flight_overview ORDER BY flight_no');
console.table(rows); // eslint-disable-line no-console
await pool.end();
