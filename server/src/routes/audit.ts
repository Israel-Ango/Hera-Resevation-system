import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { dateOnly, addDays } from '../lib/dates.js';
import { objectId, pagination } from './_common.js';

const router = Router();
router.use(requireRole('Administrator'));
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

const listSchema = z.object({
  q: z.string().trim().max(100).optional(),
  action: z.string().trim().max(50).optional(),
  userId: objectId.optional(),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  ...pagination,
});

router.get('/', async (req, res) => {
  const p = listSchema.parse(req.query);
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (p.action) where.push(`action = ${add(p.action)}`);
  if (p.userId) where.push(`user_id = ${add(p.userId)}`);
  // Dates are interpreted in UTC, matching the stored timestamps.
  if (p.from) where.push(`created_at >= ${add(`${p.from}T00:00:00Z`)}`);
  if (p.to) where.push(`created_at < ${add(`${addDays(p.to, 1)}T00:00:00Z`)}`);
  if (p.q) {
    const like = add(`%${likeEscape(p.q)}%`);
    where.push(`(summary ilike ${like} or reference ilike ${like} or username ilike ${like})`);
  }
  const whereSql = where.length ? `where ${where.join(' and ')}` : '';
  const n = params.length;
  const [logs, total, actions] = await Promise.all([
    query(
      `select id, user_id, username, role, action, entity_type, entity_id, reference, summary, changes, ip, created_at
         from audit_logs ${whereSql} order by created_at desc, id desc limit $${n + 1} offset $${n + 2}`,
      [...params, p.limit, (p.page - 1) * p.limit],
    ),
    query<{ n: number }>(`select count(*)::int as n from audit_logs ${whereSql}`, params),
    query<{ action: string }>('select distinct action from audit_logs order by action'),
  ]);
  res.json({
    logs: logs.rows.map((l) => ({
      id: String(l.id),
      user: l.user_id,
      username: l.username,
      role: l.role,
      action: l.action,
      entityType: l.entity_type,
      entityId: l.entity_id,
      reference: l.reference,
      summary: l.summary,
      changes: l.changes,
      ip: l.ip,
      createdAt: l.created_at,
    })),
    total: total.rows[0].n,
    page: p.page,
    pages: Math.max(1, Math.ceil(total.rows[0].n / p.limit)),
    actions: actions.rows.map((a) => a.action),
  });
});

export default router;
