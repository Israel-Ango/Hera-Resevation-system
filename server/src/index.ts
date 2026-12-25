import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { ensureSeed } from './seed.js';
import { createApp } from './app.js';

async function main() {
  // Development convenience: with no DATABASE_URL, run a private local PostgreSQL
  // (data kept in server/.pgdata) so no database install is needed.
  let localDb: { stop(): Promise<void> } | null = null;
  if (!process.env.DATABASE_URL && config.nodeEnv !== 'production') {
    const { startLocalPostgres, LOCAL_PORT } = await import('./localDb.js');
    localDb = await startLocalPostgres(['hera']);
    console.log(`[db] started local PostgreSQL on port ${LOCAL_PORT}`);
  }
  await connectDb();
  console.log('[db] connected');
  await ensureSeed();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[server] Hera Hospitality API listening on port ${config.port} (${config.nodeEnv})`);
  });
  const shutdown = () => server.close(() => disconnectDb().then(() => localDb?.stop()).finally(() => process.exit(0)));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
