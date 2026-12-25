import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { getSettings, publicRoom, RESERVATION_SELECT, reservationDTO, type RoomRow } from '../lib/domain.js';
import { dateOnly, addDays, todayIn, nightsBetween } from '../lib/dates.js';
import { findConflicts } from '../lib/availability.js';

const router = Router();

const checkSchema = z
  .object({
    checkIn: dateOnly,
    checkOut: dateOnly,
    category: z.string().optional(),
    excludeId: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
  })
  .refine((d) => d.checkOut > d.checkIn, { path: ['checkOut'], message: 'Check-out date must be later than the check-in date' });

/** Which rooms are free for [checkIn, checkOut). */
router.get('/', async (req, res) => {
  const p = checkSchema.parse(req.query);
  const [rooms, conflicts] = await Promise.all([
    query<RoomRow>(
      `select id, name, category, active, sort_order from rooms where active and ($1::text is null or category = $1) order by sort_order, name`,
      [p.category || null],
    ),
    findConflicts({ checkIn: p.checkIn, checkOut: p.checkOut, excludeId: p.excludeId }),
  ]);
  const result = rooms.rows.map((room) => {
    const mine = conflicts
      .filter((c) => c.room_id === room.id)
      .map((c) => ({ id: c.id, reference: c.reference, guestName: c.guest_name, checkIn: c.check_in, checkOut: c.check_out, status: c.status }));
    return { ...publicRoom(room), available: mine.length === 0, conflicts: mine };
  });
  res.json({
    checkIn: p.checkIn,
    checkOut: p.checkOut,
    nights: nightsBetween(p.checkIn, p.checkOut),
    availableCount: result.filter((r) => r.available).length,
    rooms: result,
  });
});

const calendarSchema = z.object({
  from: dateOnly.optional(),
  days: z.coerce.number().int().min(1).max(62).default(14),
  includeCancelled: z.enum(['0', '1']).default('0'),
});

/** Timeline data: all rooms plus every reservation that touches the window. */
router.get('/calendar', async (req, res) => {
  const p = calendarSchema.parse(req.query);
  const settings = await getSettings();
  const today = todayIn(settings.timezone);
  const from = p.from ?? today;
  const to = addDays(from, p.days); // exclusive
  const [rooms, reservations] = await Promise.all([
    query<RoomRow>('select id, name, category, active, sort_order from rooms where active order by sort_order, name'),
    query(
      `${RESERVATION_SELECT} where r.check_in < $1 and r.check_out > $2 and ($3 or r.status <> 'Cancelled') order by r.check_in`,
      [to, from, p.includeCancelled === '1'],
    ),
  ]);
  res.json({
    from,
    to,
    days: p.days,
    today,
    rooms: rooms.rows.map(publicRoom),
    reservations: reservations.rows.map((r) => reservationDTO(r)),
  });
});

export default router;
