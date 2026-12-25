import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { loadReservation, normalizePhone, publicGuest, type GuestRow } from '../lib/domain.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { objectId, pagination } from './_common.js';

const router = Router();
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

const listSchema = z.object({ q: z.string().trim().max(100).optional(), ...pagination });

router.get('/', async (req, res) => {
  const p = listSchema.parse(req.query);
  const params: unknown[] = [];
  let where = '';
  if (p.q) {
    params.push(`%${likeEscape(p.q)}%`);
    const conds = ['g.full_name ilike $1', 'g.phone ilike $1', 'g.email ilike $1'];
    const digits = p.q.replace(/\D/g, '');
    if (digits.length >= 3) {
      params.push(`%${digits}%`);
      conds.push('g.phone_normalized like $2');
    }
    where = `where ${conds.join(' or ')}`;
  }
  const n = params.length;
  const [rows, total] = await Promise.all([
    query<GuestRow & { reservation_count: number; last_check_in: string | null }>(
      `select g.*, count(r.id)::int as reservation_count, max(r.check_in) as last_check_in
         from guests g left join reservations r on r.guest_id = g.id
         ${where}
        group by g.id order by lower(g.full_name) limit $${n + 1} offset $${n + 2}`,
      [...params, p.limit, (p.page - 1) * p.limit],
    ),
    query<{ n: number }>(`select count(*)::int as n from guests g ${where}`, params),
  ]);
  res.json({
    guests: rows.rows.map((g) => ({ ...publicGuest(g), reservationCount: g.reservation_count, lastCheckIn: g.last_check_in })),
    total: total.rows[0].n,
    page: p.page,
    pages: Math.max(1, Math.ceil(total.rows[0].n / p.limit)),
  });
});

async function getGuest(id: string) {
  const { rows } = await query<GuestRow>('select * from guests where id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Guest not found.', 'NOT_FOUND');
  return rows[0];
}

router.get('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const guest = await getGuest(id);
  const ids = await query<{ id: string }>('select id from reservations where guest_id = $1 order by check_in desc', [id]);
  const reservations = await Promise.all(ids.rows.map((r) => loadReservation(r.id)));
  res.json({ guest: publicGuest(guest), reservations: reservations.filter(Boolean) });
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
  const guest = await getGuest(id);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (data.fullName !== undefined && data.fullName !== guest.full_name) changes.fullName = { from: guest.full_name, to: data.fullName };
  if (data.phone !== undefined && normalizePhone(data.phone) !== guest.phone_normalized) changes.phone = { from: guest.phone, to: data.phone };
  if (data.email !== undefined && (data.email ?? null) !== (guest.email ?? null)) changes.email = { from: guest.email, to: data.email };
  const fullName = data.fullName ?? guest.full_name;
  const phone = data.phone ?? guest.phone;
  const email = data.email !== undefined ? data.email : guest.email;
  const updated = (
    await query<GuestRow>(
      `update guests set full_name = $2, phone = $3, phone_normalized = $4, email = $5, updated_at = now() where id = $1 returning *`,
      [id, fullName, phone, normalizePhone(phone), email],
    )
  ).rows[0];
  if (Object.keys(changes).length) {
    await logAudit(req, 'GUEST_UPDATED', {
      summary: `Updated guest record "${updated.full_name}": ${Object.keys(changes).join(', ')} changed.`,
      entityType: 'Guest',
      entityId: id,
      changes,
    });
  }
  res.json({ guest: publicGuest(updated) });
});

export default router;
