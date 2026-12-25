import { Router } from 'express';
import { z } from 'zod';
import { AuditLog } from '../models/AuditLog.js';
import { requireRole } from '../middleware/auth.js';
import { dateOnly, parseDate, addDays } from '../lib/dates.js';
import { objectId, pagination, escapeRegex } from './_common.js';

const router = Router();
router.use(requireRole('Administrator'));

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
  const filter: Record<string, any> = {};
  if (p.action) filter.action = p.action;
  if (p.userId) filter.user = p.userId;
  if (p.from || p.to) {
    filter.createdAt = {};
    if (p.from) filter.createdAt.$gte = parseDate(p.from);
    if (p.to) filter.createdAt.$lt = parseDate(addDays(p.to, 1));
  }
  if (p.q) {
    const rx = new RegExp(escapeRegex(p.q), 'i');
    filter.$or = [{ summary: rx }, { reference: rx }, { username: rx }];
  }
  const [logs, total, actions] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((p.page - 1) * p.limit).limit(p.limit).lean(),
    AuditLog.countDocuments(filter),
    AuditLog.distinct('action'),
  ]);
  res.json({
    logs: logs.map((l) => ({
      id: String(l._id),
      user: l.user ? String(l.user) : null,
      username: l.username,
      role: l.role,
      action: l.action,
      entityType: l.entityType,
      entityId: l.entityId ? String(l.entityId) : null,
      reference: l.reference,
      summary: l.summary,
      changes: l.changes,
      ip: l.ip,
      createdAt: l.createdAt,
    })),
    total,
    page: p.page,
    pages: Math.max(1, Math.ceil(total / p.limit)),
    actions: actions.sort(),
  });
});

export default router;
