import { config } from './config.js';
import { connectDb } from './db.js';
import { ensureSeed } from './seed.js';
import { createApp } from './app.js';

async function main() {
  await connectDb();
  console.log('[db] connected');
  await ensureSeed();
  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[server] Hera Hospitality API listening on port ${config.port} (${config.nodeEnv})`);
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
