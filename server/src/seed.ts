import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { connectDb, disconnectDb, query, tx } from './db.js';

/** The hotel's 12 accommodation units. Do not add or rename without management approval. */
export const ROOM_INVENTORY = [
  { name: 'Room 1', category: 'Deluxe Room', sortOrder: 1 },
  { name: 'Room 2', category: 'Deluxe Room', sortOrder: 2 },
  { name: 'Room 3', category: 'Deluxe Room', sortOrder: 3 },
  { name: 'Room 5', category: 'Deluxe Room', sortOrder: 5 },
  { name: 'Room 6', category: 'Deluxe Room', sortOrder: 6 },
  { name: 'Room 7', category: 'Deluxe Room', sortOrder: 7 },
  { name: 'Room 9', category: 'Deluxe Room', sortOrder: 9 },
  { name: 'Room 4', category: 'Executive Room', sortOrder: 4 },
  { name: 'Room 8', category: 'Executive Room', sortOrder: 8 },
  { name: 'Apollo Suites', category: 'Business Suite', sortOrder: 20 },
  { name: 'Athena Suites', category: 'Business Suite', sortOrder: 21 },
  { name: 'Zeus', category: 'Presidential Suite', sortOrder: 30 },
] as const;

export const BCRYPT_ROUNDS = 12;

/**
 * Idempotent: inserts missing rooms (never overwrites edits made later) and
 * creates the two initial accounts ONLY when no users exist yet.
 */
export async function ensureSeed(log = console.log) {
  let roomsCreated = 0;
  for (const r of ROOM_INVENTORY) {
    const res = await query(
      `insert into rooms (name, category, sort_order) values ($1, $2, $3) on conflict ((lower(name))) do nothing`,
      [r.name, r.category, r.sortOrder],
    );
    roomsCreated += res.rowCount ?? 0;
  }

  const { adminUsername, adminPassword, receptionistUsername, receptionistPassword } = config.initial;
  const [adminHash, deskHash] = await Promise.all([
    bcrypt.hash(adminPassword, BCRYPT_ROUNDS),
    bcrypt.hash(receptionistPassword, BCRYPT_ROUNDS),
  ]);
  const usersCreated = await tx(async (c) => {
    // Lock so two instances starting together can't both create accounts.
    await c.query(`select pg_advisory_xact_lock(hashtext('hera:seed-users'))`);
    const { rows } = await c.query<{ n: number }>('select count(*)::int as n from users');
    if (rows[0].n > 0) return 0;
    await c.query(
      `insert into users (name, username, password_hash, role, must_change_password) values
         ('System Administrator', $1, $2, 'Administrator', true),
         ('Front Desk', $3, $4, 'Receptionist', true)`,
      [adminUsername, adminHash, receptionistUsername, deskHash],
    );
    await c.query(`insert into audit_logs (action, summary) values ('SYSTEM_INIT', 'Initial administrator and receptionist accounts created.')`);
    return 2;
  });
  const total = (await query<{ n: number }>('select count(*)::int as n from rooms')).rows[0].n;
  log(`[seed] rooms created: ${roomsCreated}, users created: ${usersCreated}, total rooms: ${total}`);
}

// Run directly: `npm run seed`
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  connectDb()
    .then(() => ensureSeed())
    .then(() => disconnectDb())
    .catch(async (err) => {
      console.error(err);
      await disconnectDb();
      process.exit(1);
    });
}
