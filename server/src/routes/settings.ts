import { Router } from 'express';
import { z } from 'zod';
import { getSettings, publicSettings } from '../models/Setting.js';
import { requireRole } from '../middleware/auth.js';
import { logAudit } from '../lib/audit.js';
import { isValidTimeZone, todayIn } from '../lib/dates.js';

const router = Router();

router.get('/', async (_req, res) => {
  const s = await getSettings();
  res.json({ settings: publicSettings(s), today: todayIn(s.timezone) });
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM format');
const schema = z.object({
  hotelName: z.string().trim().min(2).max(100).optional(),
  timezone: z.string().refine(isValidTimeZone, 'Unknown time zone').optional(),
  checkInTime: time.optional(),
  checkOutTime: time.optional(),
  allowSameDayTurnover: z.boolean().optional(),
});

router.put('/', requireRole('Administrator'), async (req, res) => {
  const data = schema.parse(req.body);
  const s = await getSettings();
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && (s as any)[k] !== v) {
      changes[k] = { from: (s as any)[k], to: v };
      (s as any)[k] = v;
    }
  }
  await s.save();
  if (Object.keys(changes).length) {
    await logAudit(req, 'SETTINGS_UPDATED', {
      summary: `Updated system settings: ${Object.entries(changes).map(([k, v]) => `${k} ${v.from} → ${v.to}`).join(', ')}.`,
      entityType: 'Setting',
      changes,
    });
  }
  res.json({ settings: publicSettings(s), today: todayIn(s.timezone) });
});

export default router;
