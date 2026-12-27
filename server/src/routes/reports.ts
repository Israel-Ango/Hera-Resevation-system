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

const monthlySchema = z.object({ year: z.coerce.number().int().min(2000).max(2100) });

/**
 * Twelve-month summary for one calendar year. Occupancy counts the nights of each
 * month (cancelled stays excluded); booking counts use the check-in month.
 */
router.get('/monthly', async (req, res) => {
  const { year } = monthlySchema.parse(req.query);
  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`; // exclusive

  const [roomsRes, staysRes, arrivalsRes] = await Promise.all([
    query<{ n: number }>('select count(*)::int as n from rooms where active'),
    query<{ check_in: string; check_out: string }>(
      `select r.check_in, r.check_out from reservations r join rooms rm on rm.id = r.room_id
        where rm.active and r.status <> 'Cancelled' and r.check_in < $1 and r.check_out > $2`,
      [end, start],
    ),
    query<{ status: string; check_in: string; check_out: string; guest_id: string }>(
      'select status, check_in, check_out, guest_id from reservations where check_in >= $1 and check_in < $2',
      [start, end],
    ),
  ]);
  const totalRooms = roomsRes.rows[0].n;

  const months = Array.from({ length: 12 }, (_, i) => {
    const mStart = `${year}-${String(i + 1).padStart(2, '0')}-01`;
    const mEnd = i === 11 ? end : `${year}-${String(i + 2).padStart(2, '0')}-01`;
    const nights = nightsBetween(mStart, mEnd);
    let occupied = 0;
    for (const st of staysRes.rows) {
      const a = st.check_in > mStart ? st.check_in : mStart;
      const b = st.check_out < mEnd ? st.check_out : mEnd;
      if (b > a) occupied += nightsBetween(a, b);
    }
    const arrivals = arrivalsRes.rows.filter((r) => r.check_in >= mStart && r.check_in < mEnd);
    const kept = arrivals.filter((r) => r.status !== 'Cancelled');
    const cancelled = arrivals.length - kept.length;
    const available = totalRooms * nights;
    return {
      month: mStart.slice(0, 7),
      nights,
      occupiedRoomNights: occupied,
      availableRoomNights: available,
      occupancyRate: available ? occupied / available : 0,
      reservations: arrivals.length,
      cancelled,
      cancellationRate: arrivals.length ? cancelled / arrivals.length : 0,
      guests: new Set(kept.map((r) => r.guest_id)).size,
      averageLengthOfStay: kept.length
        ? Math.round((kept.reduce((t, r) => t + nightsBetween(r.check_in, r.check_out), 0) / kept.length) * 10) / 10
        : 0,
    };
  });

  const sum = (k: 'occupiedRoomNights' | 'availableRoomNights' | 'reservations' | 'cancelled') => months.reduce((t, m) => t + m[k], 0);
  const kept = arrivalsRes.rows.filter((r) => r.status !== 'Cancelled');
  const totals = {
    occupiedRoomNights: sum('occupiedRoomNights'),
    availableRoomNights: sum('availableRoomNights'),
    occupancyRate: sum('availableRoomNights') ? sum('occupiedRoomNights') / sum('availableRoomNights') : 0,
    reservations: sum('reservations'),
    cancelled: sum('cancelled'),
    cancellationRate: sum('reservations') ? sum('cancelled') / sum('reservations') : 0,
    guests: new Set(kept.map((r) => r.guest_id)).size,
    averageLengthOfStay: kept.length
      ? Math.round((kept.reduce((t, r) => t + nightsBetween(r.check_in, r.check_out), 0) / kept.length) * 10) / 10
      : 0,
  };
  const busiest = months.reduce((b, m) => (m.occupiedRoomNights > b.occupiedRoomNights ? m : b), months[0]);

  res.json({ year, totalRooms, months, totals, busiestMonth: busiest.occupiedRoomNights > 0 ? busiest.month : null });
});

export default router;
