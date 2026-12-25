import { Router, type Request } from 'express';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { query, tx } from '../db.js';
import {
  STATUSES,
  BLOCKING_STATUSES,
  RESERVATION_SELECT,
  getSettings,
  loadReservation,
  normalizePhone,
  reservationDTO,
  type GuestRow,
  type ReservationStatus,
  type RoomRow,
} from '../lib/domain.js';
import { isAdmin } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { dateOnly, todayIn, nightsBetween } from '../lib/dates.js';
import { findConflicts, lockRoom, type Conflict } from '../lib/availability.js';
import { generateReference } from '../lib/reference.js';
import { objectId, pagination } from './_common.js';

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
    } else if (nightsBetween(d.checkIn, d.checkOut) > MAX_NIGHTS) {
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: `A reservation cannot exceed ${MAX_NIGHTS} nights` });
    }
  }
}

const createSchema = z
  .object({ ...fields, status: z.enum(['Reserved', 'Checked In']).default('Reserved') })
  .superRefine(checkDates);

const updateSchema = z.object(fields).partial().superRefine(checkDates);

async function mustLoad(id: string) {
  const r = await loadReservation(id);
  if (!r) throw new HttpError(404, 'Reservation not found.', 'NOT_FOUND');
  return r;
}

function conflictError(conflicts: Conflict[], roomName: string) {
  return new HttpError(
    409,
    `${roomName} is not available for the selected dates. It overlaps with reservation ${conflicts
      .map((c) => `${c.reference} (${c.check_in} → ${c.check_out})`)
      .join(', ')}.`,
    'ROOM_UNAVAILABLE',
    conflicts.map((c) => ({
      id: c.id,
      reference: c.reference,
      guestName: c.guest_name,
      checkIn: c.check_in,
      checkOut: c.check_out,
      status: c.status,
    })),
  );
}

async function getRoom(id: string, c?: PoolClient) {
  const { rows } = await query<RoomRow>('select id, name, category, active, sort_order from rooms where id = $1', [id], c);
  if (!rows[0]) throw new HttpError(404, 'Room not found.', 'ROOM_NOT_FOUND');
  return rows[0];
}

const cleanName = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Links to an existing guest when the phone and name match; otherwise creates a guest. */
async function resolveGuest(
  c: PoolClient,
  input: { guestId?: string | null; guestName: string; phone: string; email: string | null },
): Promise<GuestRow> {
  const name = cleanName(input.guestName);
  const norm = normalizePhone(input.phone);
  if (input.guestId) {
    const { rows } = await c.query<GuestRow>(
      `update guests set full_name = $2, phone = $3, phone_normalized = $4, email = coalesce($5, email), updated_at = now()
        where id = $1 returning *`,
      [input.guestId, name, input.phone, norm, input.email],
    );
    if (!rows[0]) throw new HttpError(404, 'Selected guest record was not found.', 'GUEST_NOT_FOUND');
    return rows[0];
  }
  const match = await c.query<GuestRow>(
    `select * from guests where phone_normalized = $1 and lower(regexp_replace(trim(full_name), '\\s+', ' ', 'g')) = lower($2)
      order by created_at limit 1`,
    [norm, name],
  );
  if (match.rows[0]) {
    const g = match.rows[0];
    if (input.email && input.email !== g.email) {
      return (await c.query<GuestRow>('update guests set email = $2, updated_at = now() where id = $1 returning *', [g.id, input.email])).rows[0];
    }
    return g;
  }
  return (
    await c.query<GuestRow>('insert into guests (full_name, phone, phone_normalized, email) values ($1, $2, $3, $4) returning *', [
      name,
      input.phone,
      norm,
      input.email,
    ])
  ).rows[0];
}

async function hotelToday() {
  return todayIn((await getSettings()).timezone);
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

const SORTS: Record<string, string> = {
  checkIn: 'r.check_in asc',
  '-checkIn': 'r.check_in desc',
  checkOut: 'r.check_out asc',
  createdAt: 'r.created_at asc',
  '-createdAt': 'r.created_at desc',
};

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

router.get('/', async (req, res) => {
  const p = listSchema.parse(req.query);
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  if (p.status) {
    const statuses = p.status.split(',').map((s) => s.trim()).filter((s) => (STATUSES as readonly string[]).includes(s));
    if (statuses.length) where.push(`r.status = any(${add(statuses)})`);
  }
  if (p.roomId) where.push(`r.room_id = ${add(p.roomId)}`);
  if (p.guestId) where.push(`r.guest_id = ${add(p.guestId)}`);
  if (p.category) where.push(`rm.category = ${add(p.category)}`);
  if (p.from) where.push(`r.check_out >= ${add(p.from)}`);
  if (p.to) where.push(`r.check_in <= ${add(p.to)}`);
  if (p.q) {
    const like = add(`%${likeEscape(p.q)}%`);
    const conds = [`r.reference ilike ${like}`, `g.full_name ilike ${like}`, `g.phone ilike ${like}`, `g.email ilike ${like}`, `rm.name ilike ${like}`];
    const digits = p.q.replace(/\D/g, '');
    if (digits.length >= 3) conds.push(`g.phone_normalized like ${add(`%${digits}%`)}`);
    where.push(`(${conds.join(' or ')})`);
  }
  const whereSql = where.length ? `where ${where.join(' and ')}` : '';
  const countParams = [...params];
  const limit = add(p.limit);
  const offset = add((p.page - 1) * p.limit);

  const [items, total] = await Promise.all([
    query(`${RESERVATION_SELECT} ${whereSql} order by ${SORTS[p.sort]}, r.id desc limit ${limit} offset ${offset}`, params),
    query<{ n: number }>(
      `select count(*)::int as n from reservations r join guests g on g.id = r.guest_id join rooms rm on rm.id = r.room_id ${whereSql}`,
      countParams,
    ),
  ]);
  const n = total.rows[0].n;
  res.json({
    reservations: items.rows.map((r) => reservationDTO(r)),
    total: n,
    page: p.page,
    pages: Math.max(1, Math.ceil(n / p.limit)),
  });
});

router.get('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  res.json({ reservation: await mustLoad(id) });
});

// ---------- Create ----------
router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  const room = await getRoom(data.roomId);
  if (!room.active) throw new HttpError(400, `${room.name} is currently inactive and cannot be booked.`, 'ROOM_INACTIVE');

  const today = await hotelToday();
  if (data.checkIn < today && !isAdmin(req)) {
    throw new HttpError(400, 'Check-in date cannot be in the past.', 'PAST_DATE');
  }
  if (data.status === 'Checked In' && !(data.checkIn <= today && today < data.checkOut)) {
    throw new HttpError(400, 'A guest can only be checked in when today falls within the stay dates.', 'INVALID_CHECKIN');
  }

  const me = req.user!;
  const id = await tx(async (c) => {
    await lockRoom(c, room.id);
    const conflicts = await findConflicts({ roomId: room.id, checkIn: data.checkIn, checkOut: data.checkOut }, c);
    if (conflicts.length) throw conflictError(conflicts, room.name);
    const guest = await resolveGuest(c, { guestId: data.guestId, guestName: data.guestName, phone: data.phone, email: data.email });
    const reference = await generateReference(today, c);
    const { rows } = await c.query<{ id: string }>(
      `insert into reservations (reference, guest_id, room_id, check_in, check_out, number_of_guests, notes, status, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) returning id`,
      [reference, guest.id, room.id, data.checkIn, data.checkOut, data.numberOfGuests ?? null, data.notes?.trim() || '', data.status, me.id],
    );
    await c.query(
      `insert into reservation_status_history (reservation_id, status, changed_by, note) values ($1, $2, $3, 'Reservation created')`,
      [rows[0].id, data.status, me.id],
    );
    return rows[0].id;
  });

  const dto = await mustLoad(id);
  await logAudit(req, 'RESERVATION_CREATED', {
    summary: `Created reservation ${dto.reference} for ${dto.guest.fullName} in ${room.name}, ${dto.checkIn} → ${dto.checkOut} (${dto.nights} night${dto.nights === 1 ? '' : 's'}).`,
    entityType: 'Reservation',
    entityId: id,
    reference: dto.reference,
  });
  res.status(201).json({ reservation: dto });
});

// ---------- Edit ----------
interface ExistingRow {
  id: string;
  reference: string;
  room_id: string;
  check_in: string;
  check_out: string;
  number_of_guests: number | null;
  notes: string;
  status: ReservationStatus;
  guest: GuestRow;
  room_name: string;
}

router.patch('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const data = updateSchema.parse(req.body);
  const me = req.user!;

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const record = (k: string, from: unknown, to: unknown) => {
    if ((from ?? null) !== (to ?? null)) changes[k] = { from: from ?? null, to: to ?? null };
  };

  const reference = await tx(async (c) => {
    const { rows } = await c.query<ExistingRow>(
      `select r.id, r.reference, r.room_id, r.check_in, r.check_out, r.number_of_guests, r.notes, r.status,
              row_to_json(g) as guest, rm.name as room_name
         from reservations r join guests g on g.id = r.guest_id join rooms rm on rm.id = r.room_id
        where r.id = $1 for update of r`,
      [id],
    );
    const existing = rows[0];
    if (!existing) throw new HttpError(404, 'Reservation not found.', 'NOT_FOUND');
    if (!isAdmin(req) && ['Cancelled', 'Checked Out'].includes(existing.status)) {
      throw new HttpError(403, `${existing.status} reservations can only be edited by an administrator.`, 'FORBIDDEN');
    }

    const next = {
      checkIn: data.checkIn ?? existing.check_in,
      checkOut: data.checkOut ?? existing.check_out,
      roomId: data.roomId ?? existing.room_id,
    };
    if (next.checkOut <= next.checkIn) {
      throw new HttpError(400, 'checkOut: Check-out date must be later than the check-in date', 'VALIDATION_ERROR');
    }
    const roomChanged = next.roomId !== existing.room_id;
    const datesOrRoomChanged = roomChanged || next.checkIn !== existing.check_in || next.checkOut !== existing.check_out;
    const room = roomChanged ? await getRoom(next.roomId, c) : { id: existing.room_id, name: existing.room_name, active: true };
    if (roomChanged && !room.active) {
      throw new HttpError(400, `${room.name} is currently inactive and cannot be booked.`, 'ROOM_INACTIVE');
    }
    if (existing.status === 'Checked In' && next.checkIn !== existing.check_in && !isAdmin(req)) {
      throw new HttpError(400, 'The check-in date of a guest who has already checked in cannot be changed.', 'INVALID_EDIT');
    }

    await lockRoom(c, room.id);
    if (datesOrRoomChanged && BLOCKING_STATUSES.includes(existing.status)) {
      const conflicts = await findConflicts({ roomId: room.id, checkIn: next.checkIn, checkOut: next.checkOut, excludeId: id }, c);
      if (conflicts.length) throw conflictError(conflicts, room.name);
    }

    // Guest details
    const old = existing.guest;
    const guestName = data.guestName ?? old.full_name;
    const guestPhone = data.phone ?? old.phone;
    const guestEmail = data.email !== undefined ? data.email : old.email;
    const identityChanged =
      (data.guestId && data.guestId !== old.id) ||
      cleanName(guestName).toLowerCase() !== cleanName(old.full_name).toLowerCase() ||
      normalizePhone(guestPhone) !== old.phone_normalized;
    let guestId = old.id;
    if (identityChanged) {
      const g = await resolveGuest(c, { guestId: data.guestId ?? null, guestName, phone: guestPhone, email: guestEmail });
      record('guest', `${old.full_name} (${old.phone})`, `${g.full_name} (${g.phone})`);
      guestId = g.id;
    } else if ((guestEmail ?? null) !== (old.email ?? null) || guestPhone !== old.phone) {
      record('guestEmail', old.email, guestEmail);
      await c.query('update guests set email = $2, phone = $3, updated_at = now() where id = $1', [old.id, guestEmail, guestPhone]);
    }

    record('room', existing.room_name, room.name);
    record('checkIn', existing.check_in, next.checkIn);
    record('checkOut', existing.check_out, next.checkOut);
    const numberOfGuests = data.numberOfGuests !== undefined ? (data.numberOfGuests ?? null) : existing.number_of_guests;
    record('numberOfGuests', existing.number_of_guests, numberOfGuests);
    const notes = data.notes !== undefined ? data.notes.trim() : existing.notes;
    if (notes !== (existing.notes || '')) changes.notes = { from: existing.notes || '', to: notes };

    await c.query(
      `update reservations set guest_id = $2, room_id = $3, check_in = $4, check_out = $5, number_of_guests = $6, notes = $7,
              updated_by = $8, updated_at = now()
        where id = $1`,
      [id, guestId, room.id, next.checkIn, next.checkOut, numberOfGuests, notes, me.id],
    );
    return existing.reference;
  });

  const dto = await mustLoad(id);
  if (Object.keys(changes).length) {
    await logAudit(req, 'RESERVATION_UPDATED', {
      summary: `Edited reservation ${reference}: ${Object.entries(changes)
        .map(([k, v]) => (k === 'notes' ? 'notes updated' : `${k} ${v.from ?? '—'} → ${v.to ?? '—'}`))
        .join('; ')}.`,
      entityType: 'Reservation',
      entityId: id,
      reference,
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
  const admin = isAdmin(req);
  const today = await hotelToday();
  const result = await tx(async (c) => {
    const { rows } = await c.query<{ reference: string; status: ReservationStatus; room_id: string; room_name: string; check_in: string; check_out: string }>(
      `select r.reference, r.status, r.room_id, rm.name as room_name, r.check_in, r.check_out
         from reservations r join rooms rm on rm.id = r.room_id where r.id = $1 for update of r`,
      [id],
    );
    const r = rows[0];
    if (!r) throw new HttpError(404, 'Reservation not found.', 'NOT_FOUND');
    const from = r.status;
    if (from === status) throw new HttpError(400, `Reservation is already ${status}.`, 'NO_CHANGE');
    if (!(admin ? ADMIN_TRANSITIONS : RECEPTION_TRANSITIONS)[from].includes(status)) {
      throw new HttpError(
        admin ? 400 : 403,
        `A reservation that is ${from} cannot be changed to ${status}${admin ? '' : ' by front-desk staff'}.`,
        'INVALID_TRANSITION',
      );
    }
    if (status === 'Checked In') {
      if (today < r.check_in) throw new HttpError(400, `This reservation starts on ${r.check_in}. Edit the check-in date to check the guest in early.`, 'EARLY_CHECKIN');
      if (today >= r.check_out && !admin) throw new HttpError(400, `This stay ended on ${r.check_out}. Extend the check-out date first.`, 'STAY_ENDED');
    }
    if (!BLOCKING_STATUSES.includes(from) && BLOCKING_STATUSES.includes(status)) {
      await lockRoom(c, r.room_id);
      const conflicts = await findConflicts({ roomId: r.room_id, checkIn: r.check_in, checkOut: r.check_out, excludeId: id }, c);
      if (conflicts.length) throw conflictError(conflicts, r.room_name);
    }
    await c.query(
      `update reservations set status = $2::text,
              cancellation_reason = case when $2::text = 'Cancelled' then $3::text when status = 'Cancelled' then null else cancellation_reason end,
              updated_by = $4, updated_at = now()
        where id = $1`,
      [id, status, note || null, req.user!.id],
    );
    await c.query('insert into reservation_status_history (reservation_id, status, changed_by, note) values ($1, $2, $3, $4)', [
      id,
      status,
      req.user!.id,
      note || null,
    ]);
    return { from, reference: r.reference, roomName: r.room_name };
  });

  await logAudit(req, status === 'Cancelled' ? 'RESERVATION_CANCELLED' : 'RESERVATION_STATUS_CHANGED', {
    summary: `${result.reference} (${result.roomName}): ${result.from} → ${status}${note ? ` — "${note}"` : ''}.`,
    entityType: 'Reservation',
    entityId: id,
    reference: result.reference,
    changes: { status: { from: result.from, to: status } },
  });
  return mustLoad(id);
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
