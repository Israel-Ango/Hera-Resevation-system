/**
 * End-to-end API test. Runs against a separate PostgreSQL database, which is
 * wiped at the start. Usage: npm test
 *
 * By default it starts a private local Postgres (see src/localDb.ts).
 * Set TEST_DATABASE_URL to use another database instead — NEVER your real one.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { startLocalPostgres } from '../src/localDb.js';

const localPg = process.env.TEST_DATABASE_URL ? null : await startLocalPostgres(['hera_test']);
const DB_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:54329/hera_test';
process.env.DATABASE_URL = DB_URL;

const { connectDb, disconnectDb } = await import('../src/db.js');
const { ensureSeed } = await import('../src/seed.js');
const { createApp } = await import('../src/app.js');
const { todayIn, addDays } = await import('../src/lib/dates.js');
const { query } = await import('../src/db.js');

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

class Client {
  cookie = '';
  constructor(private base: string) {}
  async req(method: string, path: string, body?: unknown, opts: { csrf?: boolean } = {}) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts.csrf !== false) headers['X-Requested-With'] = 'HeraHospitality';
    if (this.cookie) headers.Cookie = this.cookie;
    const res = await fetch(this.base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json as any };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown) => this.req('POST', p, b ?? {});
  patch = (p: string, b: unknown) => this.req('PATCH', p, b);
  put = (p: string, b: unknown) => this.req('PUT', p, b);
}

await connectDb(DB_URL);
await query('drop schema public cascade; create schema public;');
await disconnectDb();
await connectDb(DB_URL); // re-applies db/schema.sql to the empty database
await ensureSeed(() => undefined);

const server = createApp().listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
const today = todayIn('Africa/Lagos');
const d = (n: number) => addDays(today, n);

const admin = new Client(base);
const desk = new Client(base);
const rooms: Record<string, string> = {};
const ids: Record<string, string> = {};

try {
  console.log('Seeding & authentication');
  await test('exactly the 12 specified units are seeded', async () => {
    const all = (await query<{ name: string; category: string }>('select name, category from rooms')).rows;
    assert.equal(all.length, 12);
    assert.deepEqual(
      all.map((r) => r.name).sort(),
      ['Apollo Suites', 'Athena Suites', 'Room 1', 'Room 2', 'Room 3', 'Room 4', 'Room 5', 'Room 6', 'Room 7', 'Room 8', 'Room 9', 'Zeus'].sort(),
    );
    const cat = (c: string) => all.filter((r) => r.category === c).map((r) => r.name).sort();
    assert.deepEqual(cat('Deluxe Room'), ['Room 1', 'Room 2', 'Room 3', 'Room 5', 'Room 6', 'Room 7', 'Room 9']);
    assert.deepEqual(cat('Executive Room'), ['Room 4', 'Room 8']);
    assert.deepEqual(cat('Business Suite'), ['Apollo Suites', 'Athena Suites']);
    assert.deepEqual(cat('Presidential Suite'), ['Zeus']);
  });

  await test('seeding again is idempotent and does not reset passwords', async () => {
    const hashes = async () => (await query<{ h: string }>('select password_hash as h from users order by h')).rows.map((u) => u.h);
    const before = await hashes();
    await ensureSeed(() => undefined);
    const after = await hashes();
    assert.equal(after.length, 2);
    assert.equal((await query('select 1 from rooms')).rowCount, 12);
    assert.deepEqual(after, before);
    assert.ok(after.every((h) => h.startsWith('$2')), 'passwords are bcrypt hashes');
  });

  await test('wrong password is rejected', async () => {
    const r = await new Client(base).post('/auth/login', { username: 'Administrator', password: 'nope' });
    assert.equal(r.status, 401);
  });

  await test('requests without the CSRF header are rejected', async () => {
    const r = await new Client(base).req('POST', '/auth/login', { username: 'Administrator', password: 'Admin' }, { csrf: false });
    assert.equal(r.status, 403);
  });

  await test('unauthenticated access to private endpoints is rejected', async () => {
    assert.equal((await new Client(base).get('/reservations')).status, 401);
  });

  await test('Administrator logs in with initial credentials and must change password', async () => {
    const r = await admin.post('/auth/login', { username: 'Administrator', password: 'Admin' });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'Administrator');
    assert.equal(r.body.user.mustChangePassword, true);
    assert.equal(r.body.user.passwordHash, undefined);
    const blocked = await admin.get('/dashboard/summary');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED');
  });

  await test('weak new passwords are rejected', async () => {
    const r = await admin.post('/auth/change-password', { currentPassword: 'Admin', newPassword: 'short' });
    assert.equal(r.status, 400);
  });

  await test('Administrator changes password and gains access', async () => {
    const r = await admin.post('/auth/change-password', { currentPassword: 'Admin', newPassword: 'HeraAdmin2026' });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.mustChangePassword, false);
    assert.equal((await admin.get('/dashboard/summary')).status, 200);
  });

  await test('Receptionist logs in with initial credentials and changes password', async () => {
    const r = await desk.post('/auth/login', { username: 'receptionist', password: 'Password' });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'Receptionist');
    assert.equal((await desk.post('/auth/change-password', { currentPassword: 'Password', newPassword: 'FrontDesk2026' })).status, 200);
  });

  console.log('Role enforcement (backend)');
  await test('Receptionist is blocked from admin-only endpoints', async () => {
    const roomsRes = await admin.get('/rooms');
    for (const r of roomsRes.body.rooms) rooms[r.name] = r.id;
    assert.equal((await desk.get('/users')).status, 403);
    assert.equal((await desk.post('/users', { name: 'X', username: 'xxx', role: 'Administrator', temporaryPassword: 'abcd1234' })).status, 403);
    assert.equal((await desk.get('/audit-logs')).status, 403);
    assert.equal((await desk.get(`/reports/occupancy?from=${today}&to=${d(7)}`)).status, 403);
    assert.equal((await desk.put('/settings', { hotelName: 'Hacked' })).status, 403);
    assert.equal((await desk.post('/rooms', { name: 'Room 10', category: 'Deluxe Room' })).status, 403);
    assert.equal((await desk.patch(`/rooms/${rooms['Zeus']}`, { category: 'Deluxe Room' })).status, 403);
  });

  console.log('Reservations');
  await test('create reservation computes nights and reference', async () => {
    const r = await desk.post('/reservations', {
      guestName: 'Amaka Obi', phone: '+234 803 111 2222', email: 'amaka@example.com',
      roomId: rooms['Room 1'], checkIn: d(1), checkOut: d(4), numberOfGuests: 2, notes: 'Late arrival',
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.reservation.nights, 3);
    assert.match(r.body.reservation.reference, /^HH-\d{6}-[A-Z0-9]{4}$/);
    assert.equal(r.body.reservation.room.category, 'Deluxe Room');
    assert.equal(r.body.reservation.createdBy.username, 'Receptionist');
    ids.r1 = r.body.reservation.id;
    ids.guest = r.body.reservation.guest.id;
  });

  await test('missing required fields and bad dates are rejected', async () => {
    assert.equal((await desk.post('/reservations', { phone: '0803', roomId: rooms['Room 1'], checkIn: d(1), checkOut: d(2) })).status, 400);
    const same = await desk.post('/reservations', { guestName: 'A B', phone: '08031234567', roomId: rooms['Room 3'], checkIn: d(2), checkOut: d(2) });
    assert.equal(same.status, 400);
    assert.match(same.body.error, /later than/);
    assert.equal((await desk.post('/reservations', { guestName: 'A B', phone: '08031234567', roomId: rooms['Room 3'], checkIn: '2026-02-30', checkOut: d(2) })).status, 400);
    assert.equal((await desk.post('/reservations', { guestName: 'A B', phone: '08031234567', roomId: rooms['Room 3'], checkIn: d(-3), checkOut: d(2) })).status, 400);
  });

  await test('overlapping reservation for the same room is rejected', async () => {
    const r = await desk.post('/reservations', { guestName: 'Bola Ade', phone: '08035556666', roomId: rooms['Room 1'], checkIn: d(3), checkOut: d(5) });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'ROOM_UNAVAILABLE');
  });

  await test('check-out day is exclusive: same-day turnover is allowed', async () => {
    const r = await desk.post('/reservations', { guestName: 'Bola Ade', phone: '08035556666', roomId: rooms['Room 1'], checkIn: d(4), checkOut: d(6) });
    assert.equal(r.status, 201);
    ids.r2 = r.body.reservation.id;
  });

  await test('concurrent bookings of the same room: exactly one succeeds', async () => {
    const attempts = await Promise.all(
      Array.from({ length: 8 }, (_, i) => {
        const c = i % 2 ? admin : desk;
        return c.post('/reservations', { guestName: `Racer ${i}`, phone: `0800000000${i}`, roomId: rooms['Room 2'], checkIn: d(10), checkOut: d(12) });
      }),
    );
    const codes = attempts.map((a) => a.status).sort();
    assert.equal(codes.filter((c) => c === 201).length, 1, `codes: ${codes}`);
    assert.equal(codes.filter((c) => c === 409).length, 7, `codes: ${codes}`);
  });

  await test('availability endpoint reflects bookings', async () => {
    const r = await desk.get(`/availability?checkIn=${d(2)}&checkOut=${d(3)}`);
    assert.equal(r.status, 200);
    const room1 = r.body.rooms.find((x: any) => x.name === 'Room 1');
    assert.equal(room1.available, false);
    assert.equal(r.body.availableCount, 11);
    const r2 = await desk.get(`/availability?checkIn=${d(6)}&checkOut=${d(7)}`);
    assert.equal(r2.body.rooms.find((x: any) => x.name === 'Room 1').available, true);
  });

  await test('editing into a conflict is rejected; valid edit updates in place', async () => {
    const bad = await desk.patch(`/reservations/${ids.r2}`, { checkIn: d(3) });
    assert.equal(bad.status, 409);
    const countBefore = (await admin.get('/reservations?limit=100')).body.total;
    const ok = await desk.patch(`/reservations/${ids.r2}`, { checkOut: d(7), notes: 'Extended stay', numberOfGuests: 1 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.reservation.id, ids.r2);
    assert.equal(ok.body.reservation.nights, 3);
    assert.equal(ok.body.reservation.updatedBy.username, 'Receptionist');
    assert.equal((await admin.get('/reservations?limit=100')).body.total, countBefore);
  });

  await test('repeat bookings link to the existing guest record', async () => {
    const r = await desk.post('/reservations', { guestName: 'amaka  obi', phone: '+2348031112222', roomId: rooms['Zeus'], checkIn: d(20), checkOut: d(22) });
    assert.equal(r.status, 201);
    assert.equal(r.body.reservation.guest.id, ids.guest);
    const g = await desk.get(`/guests/${ids.guest}`);
    assert.equal(g.body.reservations.length, 2);
    ids.zeus = r.body.reservation.id;
  });

  await test('search by guest name, phone, reference and room; filters work', async () => {
    const ref = (await desk.get(`/reservations/${ids.r1}`)).body.reservation.reference;
    assert.ok((await desk.get('/reservations?q=amaka')).body.reservations.length >= 2);
    assert.ok((await desk.get('/reservations?q=8031112222')).body.reservations.length >= 2);
    assert.equal((await desk.get(`/reservations?q=${ref}`)).body.reservations[0].id, ids.r1);
    assert.ok((await desk.get('/reservations?q=zeus')).body.reservations.some((r: any) => r.id === ids.zeus));
    const cat = await desk.get('/reservations?category=Presidential%20Suite');
    assert.ok(cat.body.reservations.every((r: any) => r.room.category === 'Presidential Suite'));
    const range = await desk.get(`/reservations?from=${d(19)}&to=${d(25)}`);
    assert.deepEqual(range.body.reservations.map((r: any) => r.id), [ids.zeus]);
  });

  await test('cancellation keeps the record and frees the room', async () => {
    const c = await desk.post(`/reservations/${ids.r1}/cancel`, { reason: 'Guest request' });
    assert.equal(c.status, 200);
    assert.equal(c.body.reservation.status, 'Cancelled');
    assert.equal(c.body.reservation.statusHistory.at(-1).changedBy.username, 'Receptionist');
    assert.equal((await desk.get(`/reservations/${ids.r1}`)).body.reservation.status, 'Cancelled');
    const rebook = await desk.post('/reservations', { guestName: 'Chidi Eze', phone: '08037778888', roomId: rooms['Room 1'], checkIn: d(1), checkOut: d(4) });
    assert.equal(rebook.status, 201);
    ids.r3 = rebook.body.reservation.id;
  });

  await test('Receptionist cannot reinstate or edit a cancelled reservation; admin reinstate is availability-checked', async () => {
    assert.equal((await desk.post(`/reservations/${ids.r1}/status`, { status: 'Reserved' })).status, 403);
    assert.equal((await desk.patch(`/reservations/${ids.r1}`, { notes: 'x' })).status, 403);
    const r = await admin.post(`/reservations/${ids.r1}/status`, { status: 'Reserved' });
    assert.equal(r.status, 409, 'room was rebooked, so reinstating must conflict');
  });

  await test('check-in and check-out status flow', async () => {
    const c = await desk.post('/reservations', { guestName: 'Dayo Walk-in', phone: '08039990000', roomId: rooms['Apollo Suites'], checkIn: today, checkOut: d(2) });
    assert.equal(c.status, 201);
    ids.today = c.body.reservation.id;
    assert.equal((await desk.post(`/reservations/${ids.r3}/status`, { status: 'Checked In' })).status, 400, 'cannot check in before arrival date');
    const ci = await desk.post(`/reservations/${ids.today}/status`, { status: 'Checked In' });
    assert.equal(ci.status, 200);
    assert.equal(ci.body.reservation.status, 'Checked In');
    assert.equal((await desk.post(`/reservations/${ids.today}/status`, { status: 'Reserved' })).status, 403);
    const sum = (await desk.get('/dashboard/summary')).body;
    assert.equal(sum.occupiedNow, 1);
    assert.equal(sum.arrivalsToday.length, 1);
    const co = await desk.post(`/reservations/${ids.today}/status`, { status: 'Checked Out' });
    assert.equal(co.body.reservation.status, 'Checked Out');
    assert.equal(co.body.reservation.statusHistory.length, 3);
  });

  await test('dashboard figures match the database', async () => {
    const s = (await admin.get('/dashboard/summary')).body;
    const count = async (where = 'true') => (await query<{ n: number }>(`select count(*)::int as n from reservations where ${where}`)).rows[0].n;
    assert.equal(s.totalUnits, 12);
    assert.equal(s.counts.cancelled, await count(`status = 'Cancelled'`));
    assert.equal(s.counts.active, await count(`status in ('Reserved', 'Checked In')`));
    assert.equal(s.counts.total, await count());
    assert.equal(s.occupiedNow, 0);
    assert.equal(s.availableTonight, 12, 'the only stay covering tonight has checked out');
  });

  await test('calendar returns all rooms and non-cancelled reservations', async () => {
    const c = (await desk.get(`/availability/calendar?from=${today}&days=14`)).body;
    assert.equal(c.rooms.length, 12);
    assert.ok(c.reservations.every((r: any) => r.status !== 'Cancelled'));
    assert.ok(c.reservations.some((r: any) => r.id === ids.r3));
  });

  console.log('Administration');
  await test('admin creates, resets and deactivates staff accounts', async () => {
    const u = await admin.post('/users', { name: 'Grace N', username: 'grace', role: 'Receptionist', temporaryPassword: 'Welcome123' });
    assert.equal(u.status, 201);
    assert.equal(u.body.user.passwordHash, undefined);
    const g = new Client(base);
    assert.equal((await g.post('/auth/login', { username: 'grace', password: 'Welcome123' })).body.user.mustChangePassword, true);
    assert.equal((await admin.post(`/users/${u.body.user.id}/reset-password`, { temporaryPassword: 'Reset12345' })).status, 200);
    assert.equal((await g.get('/auth/me')).status, 401, 'old session invalidated by reset');
    assert.equal((await admin.patch(`/users/${u.body.user.id}`, { status: 'Inactive' })).status, 200);
    assert.equal((await new Client(base).post('/auth/login', { username: 'grace', password: 'Reset12345' })).status, 403);
    const me = (await admin.get('/auth/me')).body.user;
    assert.equal((await admin.patch(`/users/${me.id}`, { status: 'Inactive' })).status, 400, 'cannot deactivate self');
  });

  await test('room inventory management (admin) and settings', async () => {
    const busy = await admin.patch(`/rooms/${rooms['Room 1']}`, { active: false });
    assert.equal(busy.status, 409, 'cannot deactivate a room with upcoming bookings');
    const s = await admin.put('/settings', { checkOutTime: '11:00' });
    assert.equal(s.status, 200);
    assert.equal(s.body.settings.checkOutTime, '11:00');
    assert.equal((await admin.put('/settings', { timezone: 'Mars/Olympus' })).status, 400);
  });

  await test('occupancy report', async () => {
    const r = await admin.get(`/reports/occupancy?from=${today}&to=${d(6)}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.nights, 7);
    assert.equal(r.body.totalRooms, 12);
    assert.equal(r.body.daily.length, 7);
    const room1 = r.body.rooms.find((x: any) => x.name === 'Room 1');
    assert.equal(room1.occupiedNights, 6); // Chidi d1-d4 (3) + Bola d4-d7 clipped to d6 (3)
  });

  await test('monthly breakdown matches the period report for every month, across year ends', async () => {
    const y = Number(today.slice(0, 4));
    let totalBookings = 0;
    for (const year of [y, y + 1]) {
      const r = await admin.get(`/reports/monthly?year=${year}`);
      assert.equal(r.status, 200);
      assert.equal(r.body.months.length, 12);
      for (const m of r.body.months) {
        const first = `${m.month}-01`;
        const last = addDays(m.month === `${year}-12` ? `${year + 1}-01-01` : `${year}-${String(Number(m.month.slice(5)) + 1).padStart(2, '0')}-01`, -1);
        const p = (await admin.get(`/reports/occupancy?from=${first}&to=${last}`)).body;
        assert.equal(m.nights, p.nights, `${m.month} nights`);
        assert.equal(m.occupiedRoomNights, p.occupiedRoomNights, `${m.month} occupied room-nights`);
        assert.equal(m.availableRoomNights, p.availableRoomNights, `${m.month} available room-nights`);
        assert.equal(m.reservations, p.reservationsStartingInPeriod, `${m.month} bookings`);
        assert.equal(m.cancelled, p.statusCounts.Cancelled, `${m.month} cancellations`);
      }
      assert.equal(r.body.totals.reservations, r.body.months.reduce((t: number, m: any) => t + m.reservations, 0));
      totalBookings += r.body.totals.reservations;
    }
    assert.ok(totalBookings > 0, 'test bookings appear in the monthly figures');
    assert.equal((await desk.get(`/reports/monthly?year=${y}`)).status, 403, 'receptionists cannot see reports');
    assert.equal((await admin.get('/reports/monthly?year=abc')).status, 400);
  });

  await test('audit log records reservation activity with the acting user', async () => {
    const logs = (await admin.get('/audit-logs?limit=100')).body;
    const actions = logs.logs.map((l: any) => l.action);
    for (const a of ['LOGIN', 'PASSWORD_CHANGED', 'RESERVATION_CREATED', 'RESERVATION_UPDATED', 'RESERVATION_CANCELLED', 'RESERVATION_STATUS_CHANGED', 'USER_CREATED', 'PASSWORD_RESET']) {
      assert.ok(actions.includes(a), `missing ${a}`);
    }
    const cancel = logs.logs.find((l: any) => l.action === 'RESERVATION_CANCELLED');
    assert.equal(cancel.username, 'Receptionist');
  });

  await test('the database itself rejects an overlapping booking written directly', async () => {
    const { rows } = await query<{ room_id: string; guest_id: string; created_by: string; check_in: string; check_out: string }>(
      `select room_id, guest_id, created_by, check_in, check_out from reservations where status in ('Reserved', 'Checked In') limit 1`,
    );
    assert.ok(rows[0], 'need an active reservation to collide with');
    const r = rows[0];
    await assert.rejects(
      query(
        `insert into reservations (reference, guest_id, room_id, check_in, check_out, created_by, updated_by) values ('HH-TEST-DIRECT', $1, $2, $3, $4, $5, $5)`,
        [r.guest_id, r.room_id, r.check_in, r.check_out, r.created_by],
      ),
      (e: any) => e.code === '23P01',
    );
  });

  await test('no payment-related endpoints exist', async () => {
    for (const p of ['/payments', '/invoices', '/billing', '/transactions']) assert.equal((await admin.get(p)).status, 404);
  });

  await test('data persists across an application restart', async () => {
    server.close();
    await disconnectDb();
    await connectDb(DB_URL);
    const s2 = createApp().listen(0);
    const c = new Client(`http://127.0.0.1:${(s2.address() as AddressInfo).port}/api`);
    await c.post('/auth/login', { username: 'Receptionist', password: 'FrontDesk2026' });
    const r = await c.get(`/reservations/${ids.r3}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.reservation.guest.fullName, 'Chidi Eze');
    s2.close();
  });

  console.log(`\nAll ${passed} tests passed.`);
} finally {
  server.close();
  await disconnectDb().catch(() => undefined);
  await localPg?.stop();
}
