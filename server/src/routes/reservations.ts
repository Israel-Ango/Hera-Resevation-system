import { Router, type Request } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { Reservation, STATUSES, BLOCKING_STATUSES, type ReservationStatus } from '../models/Reservation.js';
import { Room } from '../models/Room.js';
import { Guest, normalizePhone } from '../models/Guest.js';
import { getSettings } from '../models/Setting.js';
import { isAdmin } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { dateOnly, parseDate, fmtDate, todayIn, nightsBetween } from '../lib/dates.js';
import { withRoomLock } from '../lib/roomLock.js';
import { findConflicts } from '../lib/availability.js';
import { generateReference } from '../lib/reference.js';
import { reservationDTO, RESERVATION_POPULATE } from '../lib/serialize.js';
import { objectId, pagination, escapeRegex } from './_common.js';

const router = Router();
const MAX_NIGHTS = 365;

const phone = z
  .string({ required_error: 'Phone number is required' })
  .trim()
  .min(5, 'Enter a valid phone number')
  .max(30)
  .regex(/^\+?[\d\s\-()]{5,}$/, 'Phone number may only contain digits, spaces, dashes, brackets and a leading +');

const email = z
  .union([z.string().trim().email('Enter a valid email address').max(120), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v.toLowerCase() : null));

const fields = {
  guestId: objectId.nullable().optional(),
  guestName: z.string({ required_error: "Guest's full name is required" }).trim().min(2, "Guest's full name is required").max(120),
  phone,
  email,
  roomId: objectId,
  checkIn: dateOnly,
  checkOut: dateOnly,
  numberOfGuests: z.union([z.coerce.number().int().min(1, 'At least 1 guest').max(20, 'Maximum 20 guests'), z.null()]).optional(),
  notes: z.string().max(2000, 'Notes are limited to 2000 characters').optional(),
};

function checkDates<T extends { checkIn?: string; checkOut?: string }>(d: T, ctx: z.RefinementCtx) {
  if (d.checkIn && d.checkOut) {
    if (d.checkOut <= d.checkIn) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Check-out date must be later than the check-in date' });
    } else if (nightsBetween(parseDate(d.checkIn), parseDate(d.checkOut)) > MAX_NIGHTS) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: `A reservation cannot exceed ${MAX_NIGHTS} nights` });
    }
  }
}

const createSchema = z
  .object({ ...fields, status: z.enum(['Reserved', 'Checked In']).default('Reserved') })
  .superRefine(checkDates);

const updateSchema = z.object(fields).partial().superRefine(checkDates);

async function populated(id: Types.ObjectId | string) {
  const r = await Reservation.findById(id)
    .populate(RESERVATION_POPULATE)
    .populate({ path: 'statusHistory.changedBy', select: 'name username' })
    .lean();
  if (!r) throw new HttpError(404, 'Reservation not found.', 'NOT_FOUND');
  return r;
}

function conflictError(conflicts: Awaited<ReturnType<typeof findConflicts>>, roomName: string) {
  return new HttpError(
    409,
    `${roomName} is not available for the selected dates. It overlaps with reservation ${conflicts
      .map((c) => `${c.reference} (${fmtDate(c.checkIn)} → ${fmtDate(c.checkOut)})`)
      .join(', ')}.`,
    'ROOM_UNAVAILABLE',
    conflicts.map((c) => ({
      id: String(c._id),
      reference: c.reference,
      guestName: (c.guest as any)?.fullName,
      checkIn: fmtDate(c.checkIn),
      checkOut: fmtDate(c.checkOut),
      status: c.status,
    })),
  );
}

/** Links to an existing guest when the phone and name match; otherwise creates a guest. */
async function resolveGuest(input: { guestId?: string | null; guestName: string; phone: string; email: string | null }) {
  const name = input.guestName.replace(/\s+/g, ' ').trim();
  if (input.guestId) {
    const g = await Guest.findById(input.guestId);
    if (!g) throw new HttpError(404, 'Selected guest record was not found.', 'GUEST_NOT_FOUND');
    g.fullName = name;
    g.phone = input.phone;
    if (input.email) g.email = input.email;
    await g.save();
    return g;
  }
  const candidates = await Guest.find({ phoneNormalized: normalizePhone(input.phone) });
  const match = candidates.find((c) => c.fullName.replace(/\s+/g, ' ').trim().toLowerCase() === name.toLowerCase());
  if (match) {
    if (input.email && input.email !== match.email) {
      match.email = input.email;
      await match.save();
    }
    return match;
  }
  return Guest.create({ fullName: name, phone: input.phone, email: input.email });
}

async function hotelToday() {
  const s = await getSettings();
  return todayIn(s.timezone);
}

// ---------- List & search ----------
const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.string().optional(), // comma separated
  category: z.string().optional(),
  roomId: objectId.optional(),
  guestId: objectId.optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  sort: z.enum(['checkIn', '-checkIn', '-createdAt', 'createdAt', 'checkOut']).default('-createdAt'),
  ...pagination,
});

router.get('/', async (req, res) => {
  const p = listSchema.parse(req.query);
  const filter: Record<string, any> = {};
  const and: Record<string, any>[] = [];

  if (p.status) {
    const statuses = p.status.split(',').map((s) => s.trim()).filter((s): s is ReservationStatus => (STATUSES as readonly string[]).includes(s));
    if (statuses.length) filter.status = { $in: statuses };
  }
  if (p.roomId) filter.room = new Types.ObjectId(p.roomId);
  if (p.guestId) filter.guest = new Types.ObjectId(p.guestId);
  if (p.category) {
    const roomIds = await Room.find({ category: p.category }).distinct('_id');
    and.push({ room: { $in: roomIds } });
  }
  if (p.from) and.push({ checkOut: { $gte: parseDate(p.from) } });
  if (p.to) and.push({ checkIn: { $lte: parseDate(p.to) } });
  if (p.q) {
    const rx = new RegExp(escapeRegex(p.q), 'i');
    const digits = p.q.replace(/\D/g, '');
    const guestOr: Record<string, any>[] = [{ fullName: rx }, { phone: rx }, { email: rx }];
    if (digits.length >= 3) guestOr.push({ phoneNormalized: new RegExp(escapeRegex(digits)) });
    const [guestIds, roomIds] = await Promise.all([
      Guest.find({ $or: guestOr }).distinct('_id'),
      Room.find({ name: rx }).distinct('_id'),
    ]);
    and.push({ $or: [{ reference: rx }, { guest: { $in: guestIds } }, { room: { $in: roomIds } }] });
  }
  if (and.length) filter.$and = and;

  const sortField = p.sort.replace('-', '');
  const sort: Record<string, 1 | -1> = { [sortField]: p.sort.startsWith('-') ? -1 : 1, _id: -1 };
  const [items, total] = await Promise.all([
    Reservation.find(filter).sort(sort).skip((p.page - 1) * p.limit).limit(p.limit).populate(RESERVATION_POPULATE).lean(),
    Reservation.countDocuments(filter),
  ]);
  res.json({
    reservations: items.map(reservationDTO),
    total,
    page: p.page,
    pages: Math.max(1, Math.ceil(total / p.limit)),
  });
});

router.get('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  res.json({ reservation: reservationDTO(await populated(id)) });
});

// ---------- Create ----------
router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  const room = await Room.findById(data.roomId);
  if (!room) throw new HttpError(404, 'Room not found.', 'ROOM_NOT_FOUND');
  if (!room.active) throw new HttpError(400, `${room.name} is currently inactive and cannot be booked.`, 'ROOM_INACTIVE');

  const today = await hotelToday();
  if (data.checkIn < today && !isAdmin(req)) {
    throw new HttpError(400, 'Check-in date cannot be in the past.', 'PAST_DATE');
  }
  if (data.status === 'Checked In' && !(data.checkIn <= today && today < data.checkOut)) {
    throw new HttpError(400, 'A guest can only be checked in when today falls within the stay dates.', 'INVALID_CHECKIN');
  }

  const checkIn = parseDate(data.checkIn);
  const checkOut = parseDate(data.checkOut);
  const created = await withRoomLock(room._id, async () => {
    const conflicts = await findConflicts(room._id, checkIn, checkOut);
    if (conflicts.length) throw conflictError(conflicts, room.name);
    const guest = await resolveGuest({ guestId: data.guestId, guestName: data.guestName, phone: data.phone, email: data.email });
    return Reservation.create({
      reference: await generateReference(today),
      guest: guest._id,
      room: room._id,
      checkIn,
      checkOut,
      numberOfGuests: data.numberOfGuests ?? null,
      notes: data.notes?.trim() || '',
      status: data.status,
      statusHistory: [{ status: data.status, changedBy: req.user!._id, changedAt: new Date(), note: 'Reservation created' }],
      createdBy: req.user!._id,
      updatedBy: req.user!._id,
    });
  });

  const dto = reservationDTO(await populated(created._id));
  await logAudit(req, 'RESERVATION_CREATED', {
    summary: `Created reservation ${dto.reference} for ${dto.guest && 'fullName' in dto.guest ? dto.guest.fullName : 'guest'} in ${room.name}, ${dto.checkIn} → ${dto.checkOut} (${dto.nights} night${dto.nights === 1 ? '' : 's'}).`,
    entityType: 'Reservation',
    entityId: created._id,
    reference: dto.reference,
  });
  res.status(201).json({ reservation: dto });
});

// ---------- Edit ----------
router.patch('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const data = updateSchema.parse(req.body);
  const existing = await Reservation.findById(id).populate('guest').populate('room');
  if (!existing) throw new HttpError(404, 'Reservation not found.', 'NOT_FOUND');
  if (!isAdmin(req) && ['Cancelled', 'Checked Out'].includes(existing.status)) {
    throw new HttpError(403, `${existing.status} reservations can only be edited by an administrator.`, 'FORBIDDEN');
  }

  const oldGuest = existing.guest as any;
  const oldRoom = existing.room as any;
  const next = {
    checkIn: data.checkIn ?? fmtDate(existing.checkIn)!,
    checkOut: data.checkOut ?? fmtDate(existing.checkOut)!,
    roomId: data.roomId ?? String(oldRoom._id),
  };
  if (next.checkOut <= next.checkIn) {
    throw new HttpError(400, 'checkOut: Check-out date must be later than the check-in date', 'VALIDATION_ERROR');
  }
  const datesOrRoomChanged =
    next.checkIn !== fmtDate(existing.checkIn) || next.checkOut !== fmtDate(existing.checkOut) || next.roomId !== String(oldRoom._id);

  const room = next.roomId === String(oldRoom._id) ? oldRoom : await Room.findById(next.roomId);
  if (!room) throw new HttpError(404, 'Room not found.', 'ROOM_NOT_FOUND');
  if (next.roomId !== String(oldRoom._id) && !room.active) {
    throw new HttpError(400, `${room.name} is currently inactive and cannot be booked.`, 'ROOM_INACTIVE');
  }
  if (existing.status === 'Checked In' && next.checkIn !== fmtDate(existing.checkIn) && !isAdmin(req)) {
    throw new HttpError(400, 'The check-in date of a guest who has already checked in cannot be changed.', 'INVALID_EDIT');
  }

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const record = (k: string, from: unknown, to: unknown) => {
    if ((from ?? null) !== (to ?? null)) changes[k] = { from: from ?? null, to: to ?? null };
  };

  await withRoomLock(room._id, async () => {
    if (datesOrRoomChanged && BLOCKING_STATUSES.includes(existing.status as ReservationStatus)) {
      const conflicts = await findConflicts(room._id, parseDate(next.checkIn), parseDate(next.checkOut), existing._id);
      if (conflicts.length) throw conflictError(conflicts, room.name);
    }

    // Guest details
    const guestName = data.guestName ?? oldGuest.fullName;
    const guestPhone = data.phone ?? oldGuest.phone;
    const guestEmail = data.email !== undefined ? data.email : oldGuest.email;
    const identityChanged =
      (data.guestId && data.guestId !== String(oldGuest._id)) ||
      guestName.replace(/\s+/g, ' ').trim().toLowerCase() !== oldGuest.fullName.toLowerCase() ||
      normalizePhone(guestPhone) !== oldGuest.phoneNormalized;
    if (identityChanged) {
      const g = await resolveGuest({ guestId: data.guestId ?? null, guestName, phone: guestPhone, email: guestEmail });
      record('guest', `${oldGuest.fullName} (${oldGuest.phone})`, `${g.fullName} (${g.phone})`);
      existing.guest = g._id as any;
    } else if ((guestEmail ?? null) !== (oldGuest.email ?? null) || guestPhone !== oldGuest.phone) {
      record('guestEmail', oldGuest.email, guestEmail);
      await Guest.updateOne({ _id: oldGuest._id }, { $set: { email: guestEmail, phone: guestPhone } });
    }

    record('room', oldRoom.name, room.name);
    record('checkIn', fmtDate(existing.checkIn), next.checkIn);
    record('checkOut', fmtDate(existing.checkOut), next.checkOut);
    existing.room = room._id;
    existing.checkIn = parseDate(next.checkIn);
    existing.checkOut = parseDate(next.checkOut);
    if (data.numberOfGuests !== undefined) {
      record('numberOfGuests', existing.numberOfGuests, data.numberOfGuests);
      existing.numberOfGuests = data.numberOfGuests ?? null;
    }
    if (data.notes !== undefined) {
      const notes = data.notes.trim();
      if (notes !== (existing.notes || '')) changes.notes = { from: existing.notes || '', to: notes };
      existing.notes = notes;
    }
    existing.updatedBy = req.user!._id;
    await existing.save();
  });

  const dto = reservationDTO(await populated(id));
  if (Object.keys(changes).length) {
    await logAudit(req, 'RESERVATION_UPDATED', {
      summary: `Edited reservation ${dto.reference}: ${Object.entries(changes)
        .map(([k, v]) => (k === 'notes' ? 'notes updated' : `${k} ${v.from ?? '—'} → ${v.to ?? '—'}`))
        .join('; ')}.`,
      entityType: 'Reservation',
      entityId: existing._id,
      reference: dto.reference,
      changes,
    });
  }
  res.json({ reservation: dto });
});

// ---------- Status changes ----------
const RECEPTION_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  Reserved: ['Checked In', 'Cancelled'],
  'Checked In': ['Checked Out'],
  'Checked Out': [],
  Cancelled: [],
};
const ADMIN_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  Reserved: ['Checked In', 'Cancelled'],
  'Checked In': ['Checked Out', 'Reserved', 'Cancelled'],
  'Checked Out': ['Checked In'],
  Cancelled: ['Reserved'],
};

const statusSchema = z.object({
  status: z.enum(STATUSES),
  note: z.string().trim().max(500).optional(),
});

async function changeStatus(req: Request, id: string, status: ReservationStatus, note?: string) {
  const r = await Reservation.findById(id).populate('room', 'name');
  if (!r) throw new HttpError(404, 'Reservation not found.', 'NOT_FOUND');
  const from = r.status as ReservationStatus;
  if (from === status) throw new HttpError(400, `Reservation is already ${status}.`, 'NO_CHANGE');
  const allowed = (isAdmin(req) ? ADMIN_TRANSITIONS : RECEPTION_TRANSITIONS)[from];
  if (!allowed.includes(status)) {
    throw new HttpError(
      isAdmin(req) ? 400 : 403,
      `A reservation that is ${from} cannot be changed to ${status}${isAdmin(req) ? '' : ' by front-desk staff'}.`,
      'INVALID_TRANSITION',
    );
  }
  const today = await hotelToday();
  if (status === 'Checked In') {
    const ci = fmtDate(r.checkIn)!;
    const co = fmtDate(r.checkOut)!;
    if (today < ci) throw new HttpError(400, `This reservation starts on ${ci}. Edit the check-in date to check the guest in early.`, 'EARLY_CHECKIN');
    if (today >= co && !isAdmin(req)) throw new HttpError(400, `This stay ended on ${co}. Extend the check-out date first.`, 'STAY_ENDED');
  }

  const roomName = (r.room as any).name as string;
  const apply = async () => {
    if (!BLOCKING_STATUSES.includes(from) && BLOCKING_STATUSES.includes(status)) {
      const conflicts = await findConflicts((r.room as any)._id, r.checkIn, r.checkOut, r._id);
      if (conflicts.length) throw conflictError(conflicts, roomName);
    }
    r.status = status;
    r.statusHistory.push({ status, changedBy: req.user!._id, changedAt: new Date(), note: note || undefined });
    if (status === 'Cancelled') r.cancellationReason = note || null;
    if (from === 'Cancelled') r.cancellationReason = null;
    r.updatedBy = req.user!._id;
    await r.save();
  };
  if (BLOCKING_STATUSES.includes(status)) await withRoomLock((r.room as any)._id, apply);
  else await apply();

  await logAudit(req, status === 'Cancelled' ? 'RESERVATION_CANCELLED' : 'RESERVATION_STATUS_CHANGED', {
    summary: `${r.reference} (${roomName}): ${from} → ${status}${note ? ` — "${note}"` : ''}.`,
    entityType: 'Reservation',
    entityId: r._id,
    reference: r.reference,
    changes: { status: { from, to: status } },
  });
  return reservationDTO(await populated(r._id));
}

router.post('/:id/status', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const { status, note } = statusSchema.parse(req.body);
  res.json({ reservation: await changeStatus(req, id, status, note) });
});

router.post('/:id/cancel', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const { reason } = z.object({ reason: z.string().trim().max(500).optional() }).parse(req.body ?? {});
  res.json({ reservation: await changeStatus(req, id, 'Cancelled', reason) });
});

export default router;
