import { Router } from 'express';
import { z } from 'zod';
import { Guest, publicGuest, normalizePhone } from '../models/Guest.js';
import { Reservation } from '../models/Reservation.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { fmtDate } from '../lib/dates.js';
import { reservationDTO, RESERVATION_POPULATE } from '../lib/serialize.js';
import { objectId, pagination, escapeRegex } from './_common.js';

const router = Router();

const listSchema = z.object({ q: z.string().trim().max(100).optional(), ...pagination });

router.get('/', async (req, res) => {
  const p = listSchema.parse(req.query);
  const filter: Record<string, any> = {};
  if (p.q) {
    const rx = new RegExp(escapeRegex(p.q), 'i');
    const digits = p.q.replace(/\D/g, '');
    filter.$or = [{ fullName: rx }, { phone: rx }, { email: rx }];
    if (digits.length >= 3) filter.$or.push({ phoneNormalized: new RegExp(escapeRegex(digits)) });
  }
  const [guests, total] = await Promise.all([
    Guest.find(filter).sort({ fullName: 1 }).skip((p.page - 1) * p.limit).limit(p.limit),
    Guest.countDocuments(filter),
  ]);
  const stats = await Reservation.aggregate<{ _id: any; count: number; lastCheckIn: Date }>([
    { $match: { guest: { $in: guests.map((g) => g._id) } } },
    { $group: { _id: '$guest', count: { $sum: 1 }, lastCheckIn: { $max: '$checkIn' } } },
  ]);
  const byId = new Map(stats.map((s) => [String(s._id), s]));
  res.json({
    guests: guests.map((g) => ({
      ...publicGuest(g),
      reservationCount: byId.get(String(g._id))?.count ?? 0,
      lastCheckIn: fmtDate(byId.get(String(g._id))?.lastCheckIn),
    })),
    total,
    page: p.page,
    pages: Math.max(1, Math.ceil(total / p.limit)),
  });
});

router.get('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const guest = await Guest.findById(id);
  if (!guest) throw new HttpError(404, 'Guest not found.', 'NOT_FOUND');
  const reservations = await Reservation.find({ guest: id }).populate(RESERVATION_POPULATE).sort({ checkIn: -1 }).lean();
  res.json({ guest: publicGuest(guest), reservations: reservations.map(reservationDTO) });
});

const updateSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120).optional(),
  phone: z.string().trim().min(5).max(30).regex(/^\+?[\d\s\-()]{5,}$/, 'Enter a valid phone number').optional(),
  email: z
    .union([z.string().trim().email('Enter a valid email address').max(120), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v ? v.toLowerCase() : null)),
});

router.patch('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const data = updateSchema.parse(req.body);
  const guest = await Guest.findById(id);
  if (!guest) throw new HttpError(404, 'Guest not found.', 'NOT_FOUND');
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (data.fullName !== undefined && data.fullName !== guest.fullName) changes.fullName = { from: guest.fullName, to: data.fullName };
  if (data.phone !== undefined && normalizePhone(data.phone) !== guest.phoneNormalized) changes.phone = { from: guest.phone, to: data.phone };
  if (data.email !== undefined && (data.email ?? null) !== (guest.email ?? null)) changes.email = { from: guest.email, to: data.email };
  if (data.fullName !== undefined) guest.fullName = data.fullName;
  if (data.phone !== undefined) guest.phone = data.phone;
  if (data.email !== undefined) guest.email = data.email;
  await guest.save();
  if (Object.keys(changes).length) {
    await logAudit(req, 'GUEST_UPDATED', {
      summary: `Updated guest record "${guest.fullName}": ${Object.keys(changes).join(', ')} changed.`,
      entityType: 'Guest',
      entityId: guest._id,
      changes,
    });
  }
  res.json({ guest: publicGuest(guest) });
});

export default router;
