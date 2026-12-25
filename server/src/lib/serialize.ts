import { fmtDate, nightsBetween } from './dates.js';

type AnyDoc = Record<string, any>;

function userRef(u: AnyDoc | null | undefined) {
  if (!u) return null;
  if (u.username === undefined) return { id: String(u._id ?? u) };
  return { id: String(u._id), name: u.name, username: u.username };
}

export function reservationDTO(r: AnyDoc) {
  const guest = r.guest && r.guest.fullName !== undefined
    ? { id: String(r.guest._id), fullName: r.guest.fullName, phone: r.guest.phone, email: r.guest.email || null }
    : r.guest ? { id: String(r.guest) } : null;
  const room = r.room && r.room.name !== undefined
    ? { id: String(r.room._id), name: r.room.name, category: r.room.category, active: r.room.active }
    : r.room ? { id: String(r.room) } : null;
  return {
    id: String(r._id),
    reference: r.reference,
    guest,
    room,
    checkIn: fmtDate(r.checkIn),
    checkOut: fmtDate(r.checkOut),
    nights: nightsBetween(r.checkIn, r.checkOut),
    numberOfGuests: r.numberOfGuests ?? null,
    notes: r.notes || '',
    status: r.status,
    cancellationReason: r.cancellationReason || null,
    statusHistory: (r.statusHistory || []).map((h: AnyDoc) => ({
      status: h.status,
      changedBy: userRef(h.changedBy),
      changedAt: h.changedAt,
      note: h.note || null,
    })),
    createdBy: userRef(r.createdBy),
    updatedBy: userRef(r.updatedBy),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

export const RESERVATION_POPULATE = [
  { path: 'guest', select: 'fullName phone email' },
  { path: 'room', select: 'name category active' },
  { path: 'createdBy', select: 'name username' },
  { path: 'updatedBy', select: 'name username' },
];
