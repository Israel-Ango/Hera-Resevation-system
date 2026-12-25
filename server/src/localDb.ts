/**
 * Runs a private PostgreSQL for local development and tests, so you don't need
 * Postgres installed. Data lives in server/.pgdata (git-ignored).
 *
 *   npm run db:local   → starts it on port 54329 and keeps running
 *
 * Then use DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54329/hera
 * In production, use your Supabase connection string instead.
 */
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LOCAL_PORT = 54329;
const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.pgdata');

/** If a local Postgres is already running (e.g. `npm run dev` in another terminal), reuse it. */
async function reuseRunning(databases: string[]) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ host: '127.0.0.1', port: LOCAL_PORT, user: 'postgres', password: 'postgres', database: 'postgres' });
  try {
    await client.connect();
  } catch {
    return null;
  }
  for (const db of databases) {
    const exists = await client.query('select 1 from pg_database where datname = $1', [db]);
    if (!exists.rowCount) await client.query(`create database "${db}"`);
  }
  await client.end();
  return { stop: async () => undefined }; // not ours to stop
}

export async function startLocalPostgres(databases = ['hera', 'hera_test']) {
  const running = await reuseRunning(databases);
  if (running) return running;
  let stopping = false;
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port: LOCAL_PORT,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'], // match Supabase (UTF-8)
    onLog: () => undefined,
    onError: (e) => {
      if (!stopping) console.error('[local-db]', e);
    },
  });
  if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
  for (const db of databases) {
    try {
      await pg.createDatabase(db);
    } catch {
      /* already exists */
    }
  }
  const stop = pg.stop.bind(pg);
  pg.stop = async () => {
    stopping = true;
    await stop();
  };
  return pg;
}

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('localDb.ts')) {
  const pg = await startLocalPostgres();
  console.log(`[local-db] PostgreSQL running on 127.0.0.1:${LOCAL_PORT} (databases: hera, hera_test). Ctrl+C to stop.`);
  const stop = async () => {
    await pg.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
