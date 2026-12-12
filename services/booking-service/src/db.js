import pg from 'pg';
import { config } from './config.js';

// A pool keeps a few connections open and reuses them.
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

// Run several statements as ONE unit: all succeed, or none do.
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
