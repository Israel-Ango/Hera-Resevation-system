import { Router } from 'express';
import { z } from 'zod';
import { Room } from '../models/Room.js';
import { Reservation } from '../models/Reservation.js';
import { requireRole } from '../middleware/auth.js';
import { dateOnly, parseDate, addDays, nightsBetween, fmtDate, DAY_MS } from '../lib/dates.js';

const router = Router();
router.use(requireRole('Administrator'));

const schema = z
  .object({ from: dateOnly, to: dateOnly })
  .refine((d) => d.to >= d.from, { path: ['to'], message: '"To" date must be on or after the "From" date' })
  .refine((d) => nightsBetween(parseDate(d.from), parseDate(d.to)) <= 366, { path: ['to'], message: 'Reports are limited to one year' });

/** Occupancy for the nights from `from` to `to` inclusive. Cancelled stays are excluded. */
router.get('/occupancy', async (req, res) => {
  const p = schema.parse(req.query);
  const start = parseDate(p.from);
  const end = parseDate(addDays(p.to, 1)); // exclusive
  const nights = nightsBetween(start, end);

  const [rooms, stays, arrivalsInPeriod] = await Promise.all([
    Room.find({ active: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    Reservation.find({ status: { $ne: 'Cancelled' }, checkIn: { $lt: end }, checkOut: { $gt: start } }).lean(),
    Reservation.find({ checkIn: { $gte: start, $lt: end } }).select('status checkIn checkOut').lean(),
  ]);

  const perRoom = new Map<string, number>(rooms.map((r) => [String(r._id), 0]));
  const daily = Array.from({ length: nights }, (_, i) => ({ date: addDays(p.from, i), occupied: 0 }));
  for (const s of stays) {
    const a = Math.max(s.checkIn.getTime(), start.getTime());
    const b = Math.min(s.checkOut.getTime(), end.getTime());
    const n = Math.round((b - a) / DAY_MS);
    if (n <= 0 || !perRoom.has(String(s.room))) continue;
    perRoom.set(String(s.room), perRoom.get(String(s.room))! + n);
    const offset = Math.round((a - start.getTime()) / DAY_MS);
    for (let i = 0; i < n; i++) daily[offset + i].occupied++;
  }

  const roomRows = rooms.map((r) => {
    const occ = perRoom.get(String(r._id)) || 0;
    return { id: String(r._id), name: r.name, category: r.category, occupiedNights: occ, occupancyRate: nights ? occ / nights : 0 };
  });
  const categories = [...new Set(rooms.map((r) => r.category))].map((category) => {
    const rs = roomRows.filter((r) => r.category === category);
    const occ = rs.reduce((a, r) => a + r.occupiedNights, 0);
    return { category, rooms: rs.length, occupiedNights: occ, availableNights: rs.length * nights, occupancyRate: rs.length && nights ? occ / (rs.length * nights) : 0 };
  });
  const totalOcc = roomRows.reduce((a, r) => a + r.occupiedNights, 0);
  const statusCounts: Record<string, number> = { Reserved: 0, 'Checked In': 0, 'Checked Out': 0, Cancelled: 0 };
  for (const r of arrivalsInPeriod) statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
  const nonCancelled = arrivalsInPeriod.filter((r) => r.status !== 'Cancelled');
  const avgStay = nonCancelled.length
    ? nonCancelled.reduce((a, r) => a + nightsBetween(r.checkIn, r.checkOut), 0) / nonCancelled.length
    : 0;

  res.json({
    from: p.from,
    to: p.to,
    nights,
    totalRooms: rooms.length,
    occupiedRoomNights: totalOcc,
    availableRoomNights: rooms.length * nights,
    occupancyRate: rooms.length && nights ? totalOcc / (rooms.length * nights) : 0,
    reservationsStartingInPeriod: arrivalsInPeriod.length,
    statusCounts,
    cancellationRate: arrivalsInPeriod.length ? statusCounts.Cancelled / arrivalsInPeriod.length : 0,
    averageLengthOfStay: Math.round(avgStay * 10) / 10,
    rooms: roomRows,
    categories,
    daily,
    generatedAt: fmtDate(new Date()),
  });
});

export default router;
