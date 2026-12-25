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

export async function startLocalPostgres(databases = ['hera', 'hera_test']) {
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
