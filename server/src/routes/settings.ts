import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { getSettings, publicSettings, type SettingsRow } from '../lib/domain.js';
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
  const current = publicSettings(await getSettings());
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(data)) {
    const key = k as keyof typeof current;
    if (v !== undefined && current[key] !== v) changes[k] = { from: current[key], to: v };
  }
  const next = { ...current, ...data };
  const saved = (
    await query<SettingsRow>(
      `update settings set hotel_name = $1, timezone = $2, check_in_time = $3, check_out_time = $4, allow_same_day_turnover = $5,
              updated_at = now()
        where key = 'global'
        returning hotel_name, timezone, check_in_time, check_out_time, allow_same_day_turnover`,
      [next.hotelName, next.timezone, next.checkInTime, next.checkOutTime, next.allowSameDayTurnover],
    )
  ).rows[0];
  if (Object.keys(changes).length) {
    await logAudit(req, 'SETTINGS_UPDATED', {
      summary: `Updated system settings: ${Object.entries(changes).map(([k, v]) => `${k} ${v.from} → ${v.to}`).join(', ')}.`,
      entityType: 'Setting',
      changes,
    });
  }
  res.json({ settings: publicSettings(saved), today: todayIn(saved.timezone) });
});

export default router;
