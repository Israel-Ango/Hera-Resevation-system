import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { Room, User, getSettings, AuditLog } from './models/index.js';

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
    const res = await Room.updateOne(
      { nameLower: r.name.toLowerCase() },
      { $setOnInsert: { ...r, nameLower: r.name.toLowerCase(), active: true } },
      { upsert: true },
    );
    if (res.upsertedCount) roomsCreated++;
  }
  await getSettings();

  let usersCreated = 0;
  if ((await User.estimatedDocumentCount()) === 0 && (await User.countDocuments()) === 0) {
    const { adminUsername, adminPassword, receptionistUsername, receptionistPassword } = config.initial;
    await User.create([
      {
        name: 'System Administrator',
        username: adminUsername,
        passwordHash: await bcrypt.hash(adminPassword, BCRYPT_ROUNDS),
        role: 'Administrator',
        mustChangePassword: true,
      },
      {
        name: 'Front Desk',
        username: receptionistUsername,
        passwordHash: await bcrypt.hash(receptionistPassword, BCRYPT_ROUNDS),
        role: 'Receptionist',
        mustChangePassword: true,
      },
    ]);
    usersCreated = 2;
    await AuditLog.create({ action: 'SYSTEM_INIT', summary: 'Initial administrator and receptionist accounts created.' });
  }
  log(`[seed] rooms created: ${roomsCreated}, users created: ${usersCreated}, total rooms: ${await Room.countDocuments()}`);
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
