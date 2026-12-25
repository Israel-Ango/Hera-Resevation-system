import { Router } from 'express';
import { Room } from '../models/Room.js';
import { Reservation, BLOCKING_STATUSES } from '../models/Reservation.js';
import { getSettings } from '../models/Setting.js';
import { parseDate, addDays, todayIn } from '../lib/dates.js';
import { blockingInRange } from '../lib/availability.js';
import { reservationDTO, RESERVATION_POPULATE } from '../lib/serialize.js';

const router = Router();

router.get('/summary', async (_req, res) => {
  const settings = await getSettings();
  const today = todayIn(settings.timezone);
  const T = parseDate(today);
  const T1 = parseDate(addDays(today, 1));

  const [rooms, tonight, arrivals, departures, overdue, inHouse, upcoming, recent, statusCounts] = await Promise.all([
    Room.find({ active: true }).select('_id').lean(),
    blockingInRange(T, T1),
    Reservation.find({ checkIn: T, status: { $in: ['Reserved', 'Checked In'] } }).populate(RESERVATION_POPULATE).sort({ createdAt: 1 }).lean(),
    Reservation.find({ checkOut: T, status: { $in: ['Checked In', 'Checked Out'] } }).populate(RESERVATION_POPULATE).lean(),
    Reservation.find({ checkOut: { $lt: T }, status: 'Checked In' }).populate(RESERVATION_POPULATE).lean(),
    Reservation.find({ status: 'Checked In' }).populate(RESERVATION_POPULATE).sort({ checkOut: 1 }).lean(),
    Reservation.find({ checkIn: { $gt: T }, status: 'Reserved' }).populate(RESERVATION_POPULATE).sort({ checkIn: 1 }).limit(10).lean(),
    Reservation.find().populate(RESERVATION_POPULATE).sort({ createdAt: -1 }).limit(8).lean(),
    Reservation.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);

  const activeRoomIds = new Set(rooms.map((r) => String(r._id)));
  const occupiedRooms = new Set(inHouse.map((r) => String((r.room as any)._id)));
  const bookedTonight = new Set(tonight.map((r) => String(r.room)).filter((id) => activeRoomIds.has(id)));
  const counts = Object.fromEntries(statusCounts.map((s) => [s._id, s.n]));
  const upcomingCount = await Reservation.countDocuments({ checkIn: { $gt: T }, status: 'Reserved' });

  res.json({
    today,
    totalUnits: rooms.length,
    occupiedNow: occupiedRooms.size,
    bookedTonight: bookedTonight.size,
    availableTonight: rooms.length - bookedTonight.size,
    counts: {
      reserved: counts['Reserved'] || 0,
      checkedIn: counts['Checked In'] || 0,
      checkedOut: counts['Checked Out'] || 0,
      cancelled: counts['Cancelled'] || 0,
      active: (counts['Reserved'] || 0) + (counts['Checked In'] || 0),
      total: Object.values(counts).reduce((a, b) => a + (b as number), 0),
      upcoming: upcomingCount,
    },
    arrivalsToday: arrivals.map(reservationDTO),
    departuresToday: departures.map(reservationDTO),
    overdueDepartures: overdue.map(reservationDTO),
    inHouse: inHouse.map(reservationDTO),
    upcoming: upcoming.map(reservationDTO),
    recent: recent.map(reservationDTO),
    blockingStatuses: BLOCKING_STATUSES,
  });
});

export default router;
