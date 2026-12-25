import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import type { RoomRow } from '../lib/domain.js';
import { dateOnly, addDays, nightsBetween } from '../lib/dates.js';

const router = Router();
router.use(requireRole('Administrator'));

const schema = z
  .object({ from: dateOnly, to: dateOnly })
  .refine((d) => d.to >= d.from, { path: ['to'], message: '"To" date must be on or after the "From" date' })
  .refine((d) => nightsBetween(d.from, d.to) <= 366, { path: ['to'], message: 'Reports are limited to one year' });

/** Occupancy for the nights from `from` to `to` inclusive. Cancelled stays are excluded. */
router.get('/occupancy', async (req, res) => {
  const p = schema.parse(req.query);
  const end = addDays(p.to, 1); // exclusive
  const nights = nightsBetween(p.from, end);

  const [roomsRes, staysRes, arrivalsRes] = await Promise.all([
    query<RoomRow>('select id, name, category, active, sort_order from rooms where active order by sort_order, name'),
    query<{ room_id: string; check_in: string; check_out: string }>(
      `select room_id, check_in, check_out from reservations where status <> 'Cancelled' and check_in < $1 and check_out > $2`,
      [end, p.from],
    ),
    query<{ status: string; check_in: string; check_out: string }>(
      'select status, check_in, check_out from reservations where check_in >= $1 and check_in < $2',
      [p.from, end],
    ),
  ]);
  const rooms = roomsRes.rows;
  const arrivalsInPeriod = arrivalsRes.rows;

  const perRoom = new Map<string, number>(rooms.map((r) => [r.id, 0]));
  const daily = Array.from({ length: nights }, (_, i) => ({ date: addDays(p.from, i), occupied: 0 }));
  for (const s of staysRes.rows) {
    const a = s.check_in > p.from ? s.check_in : p.from;
    const b = s.check_out < end ? s.check_out : end;
    const n = nightsBetween(a, b);
    if (n <= 0 || !perRoom.has(s.room_id)) continue;
    perRoom.set(s.room_id, perRoom.get(s.room_id)! + n);
    const offset = nightsBetween(p.from, a);
    for (let i = 0; i < n; i++) daily[offset + i].occupied++;
  }

  const roomRows = rooms.map((r) => {
    const occ = perRoom.get(r.id) || 0;
    return { id: r.id, name: r.name, category: r.category, occupiedNights: occ, occupancyRate: nights ? occ / nights : 0 };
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
    ? nonCancelled.reduce((a, r) => a + nightsBetween(r.check_in, r.check_out), 0) / nonCancelled.length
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
    generatedAt: new Date().toISOString().slice(0, 10),
  });
});

export default router;
