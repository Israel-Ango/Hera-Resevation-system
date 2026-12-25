import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';

// Return DATE columns as 'YYYY-MM-DD' strings (no time-zone shifting), and
// bigint counts as numbers.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(20, (v) => Number(v));

let pool: pg.Pool | null = null;

function needsSsl(url: string) {
  if (config.databaseSsl !== undefined) return config.databaseSsl;
  return !/@(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(url);
}

export function getPool() {
  if (!pool) throw new Error('Database not connected');
  return pool;
}

export type Queryable = pg.Pool | pg.PoolClient;

export async function query<T extends pg.QueryResultRow = any>(text: string, params: unknown[] = [], client?: Queryable) {
  return (client ?? getPool()).query<T>(text, params);
}

/** Runs fn inside a transaction; rolls back on any error. */
export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

const schemaPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'schema.sql');

export async function connectDb(url = config.databaseUrl) {
  pool = new pg.Pool({
    connectionString: url,
    ssl: needsSsl(url) ? { rejectUnauthorized: false } : undefined,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', (err) => console.error('[db] idle client error', err.message));
  try {
    await pool.query('select 1');
  } catch (err: any) {
    const hint =
      err?.code === '28P01' || /password authentication failed/i.test(err?.message)
        ? 'The database password in DATABASE_URL is wrong.'
        : /ENOTFOUND|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT/.test(err?.code || err?.message)
          ? 'Cannot reach the database host. With Supabase, use the "Session pooler" connection string.'
          : /Tenant or user not found/i.test(err?.message)
            ? 'The user name in DATABASE_URL is wrong. With the Supabase pooler it looks like postgres.<project-ref>.'
            : 'Could not connect to the database.';
    throw new Error(`${hint} (${err?.code || ''} ${err?.message || err})`);
  }
  await pool.query(fs.readFileSync(schemaPath, 'utf8'));
  return pool;
}

export async function disconnectDb() {
  await pool?.end();
  pool = null;
}
