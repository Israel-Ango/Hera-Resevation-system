import { Router } from 'express';
import { query } from '../db.js';
import { BLOCKING_STATUSES, getSettings, RESERVATION_SELECT, reservationDTO } from '../lib/domain.js';
import { addDays, todayIn } from '../lib/dates.js';
import { findConflicts } from '../lib/availability.js';

const router = Router();

const list = async (where: string, params: unknown[], order: string, limit?: number) =>
  (await query(`${RESERVATION_SELECT} where ${where} order by ${order}${limit ? ` limit ${limit}` : ''}`, params)).rows.map((r) =>
    reservationDTO(r),
  );

router.get('/summary', async (_req, res) => {
  const settings = await getSettings();
  const today = todayIn(settings.timezone);

  const [rooms, tonight, arrivals, departures, overdue, inHouse, upcoming, recent, statusCounts, upcomingCount] = await Promise.all([
    query<{ id: string }>('select id from rooms where active'),
    findConflicts({ checkIn: today, checkOut: addDays(today, 1) }),
    list(`r.check_in = $1 and r.status in ('Reserved', 'Checked In')`, [today], 'r.created_at'),
    list(`r.check_out = $1 and r.status in ('Checked In', 'Checked Out')`, [today], 'r.created_at'),
    list(`r.check_out < $1 and r.status = 'Checked In'`, [today], 'r.check_out'),
    list(`r.status = 'Checked In'`, [], 'r.check_out'),
    list(`r.check_in > $1 and r.status = 'Reserved'`, [today], 'r.check_in', 10),
    list('true', [], 'r.created_at desc', 8),
    query<{ status: string; n: number }>('select status, count(*)::int as n from reservations group by status'),
    query<{ n: number }>(`select count(*)::int as n from reservations where check_in > $1 and status = 'Reserved'`, [today]),
  ]);

  const activeRoomIds = new Set(rooms.rows.map((r) => r.id));
  const occupiedRooms = new Set(inHouse.map((r) => r.room.id));
  // With same-day turnover a guest leaving today doesn't hold the room tonight.
  const bookedTonight = new Set(tonight.filter((r) => r.check_out > today).map((r) => r.room_id).filter((id) => activeRoomIds.has(id)));
  const counts = Object.fromEntries(statusCounts.rows.map((s) => [s.status, s.n]));
  const total = rooms.rows.length;

  res.json({
    today,
    totalUnits: total,
    occupiedNow: occupiedRooms.size,
    bookedTonight: bookedTonight.size,
    availableTonight: total - bookedTonight.size,
    counts: {
      reserved: counts['Reserved'] || 0,
      checkedIn: counts['Checked In'] || 0,
      checkedOut: counts['Checked Out'] || 0,
      cancelled: counts['Cancelled'] || 0,
      active: (counts['Reserved'] || 0) + (counts['Checked In'] || 0),
      total: Object.values(counts).reduce((a, b) => a + (b as number), 0),
      upcoming: upcomingCount.rows[0].n,
    },
    arrivalsToday: arrivals,
    departuresToday: departures,
    overdueDepartures: overdue,
    inHouse,
    upcoming,
    recent,
    blockingStatuses: BLOCKING_STATUSES,
  });
});

export default router;
