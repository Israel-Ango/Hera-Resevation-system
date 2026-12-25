import type { Types } from 'mongoose';
import { Reservation, BLOCKING_STATUSES } from '../models/Reservation.js';
import { getSettings } from '../models/Setting.js';

/**
 * Active reservations for a room that overlap [checkIn, checkOut).
 * Check-in is inclusive and check-out exclusive. If same-day turnover is
 * disabled in settings, a departure on the arrival date also conflicts.
 */
export async function findConflicts(
  roomId: Types.ObjectId | string,
  checkIn: Date,
  checkOut: Date,
  excludeId?: Types.ObjectId | string,
) {
  const settings = await getSettings();
  const query: Record<string, unknown> = {
    room: roomId,
    status: { $in: BLOCKING_STATUSES },
    checkIn: { $lt: checkOut },
    checkOut: settings.allowSameDayTurnover ? { $gt: checkIn } : { $gte: checkIn },
  };
  if (excludeId) query._id = { $ne: excludeId };
  return Reservation.find(query).populate('guest', 'fullName').sort({ checkIn: 1 });
}

/** Blocking reservations overlapping a range, for all rooms at once. */
export async function blockingInRange(checkIn: Date, checkOut: Date) {
  const settings = await getSettings();
  return Reservation.find({
    status: { $in: BLOCKING_STATUSES },
    checkIn: { $lt: checkOut },
    checkOut: settings.allowSameDayTurnover ? { $gt: checkIn } : { $gte: checkIn },
  })
    .populate('guest', 'fullName')
    .lean();
}
