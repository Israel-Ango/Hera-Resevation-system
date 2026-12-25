import { Router } from 'express';
import { z } from 'zod';
import { Room, publicRoom } from '../models/Room.js';
import { Reservation } from '../models/Reservation.js';
import { getSettings } from '../models/Setting.js';
import { HttpError } from '../lib/errors.js';
import { dateOnly, parseDate, fmtDate, addDays, todayIn, nightsBetween } from '../lib/dates.js';
import { blockingInRange } from '../lib/availability.js';
import { reservationDTO, RESERVATION_POPULATE } from '../lib/serialize.js';

const router = Router();

const checkSchema = z
  .object({
    checkIn: dateOnly,
    checkOut: dateOnly,
    category: z.string().optional(),
    excludeId: z.string().optional(),
  })
  .refine((d) => d.checkOut > d.checkIn, { path: ['checkOut'], message: 'Check-out date must be later than the check-in date' });

/** Which rooms are free for [checkIn, checkOut). */
router.get('/', async (req, res) => {
  const p = checkSchema.parse(req.query);
  const ci = parseDate(p.checkIn);
  const co = parseDate(p.checkOut);
  const [rooms, blocking] = await Promise.all([
    Room.find({ active: true, ...(p.category ? { category: p.category } : {}) }).sort({ sortOrder: 1, name: 1 }),
    blockingInRange(ci, co),
  ]);
  const result = rooms.map((room) => {
    const conflicts = blocking
      .filter((r) => r.room.equals(room._id) && String(r._id) !== p.excludeId)
      .map((r) => ({
        id: String(r._id),
        reference: r.reference,
        guestName: (r.guest as any)?.fullName ?? null,
        checkIn: fmtDate(r.checkIn),
        checkOut: fmtDate(r.checkOut),
        status: r.status,
      }));
    return { ...publicRoom(room), available: conflicts.length === 0, conflicts };
  });
  res.json({
    checkIn: p.checkIn,
    checkOut: p.checkOut,
    nights: nightsBetween(ci, co),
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
  const from = p.from ?? todayIn(settings.timezone);
  const to = addDays(from, p.days); // exclusive
  if (!from) throw new HttpError(400, 'Invalid start date.');
  const statusFilter = p.includeCancelled === '1' ? {} : { status: { $ne: 'Cancelled' } };
  const [rooms, reservations] = await Promise.all([
    Room.find({ active: true }).sort({ sortOrder: 1, name: 1 }),
    Reservation.find({ ...statusFilter, checkIn: { $lt: parseDate(to) }, checkOut: { $gt: parseDate(from) } })
      .populate(RESERVATION_POPULATE)
      .sort({ checkIn: 1 })
      .lean(),
  ]);
  res.json({ from, to, days: p.days, today: todayIn(settings.timezone), rooms: rooms.map(publicRoom), reservations: reservations.map(reservationDTO) });
});

export default router;
