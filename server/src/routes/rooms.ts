import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { publicRoom, ROOM_CATEGORIES, BLOCKING_STATUSES, getSettings, type RoomRow } from '../lib/domain.js';
import { requireRole, isAdmin } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { todayIn } from '../lib/dates.js';
import { objectId } from './_common.js';

const router = Router();
const ROOM_COLUMNS = 'id, name, category, active, sort_order';

router.get('/', async (req, res) => {
  const includeInactive = isAdmin(req) && req.query.includeInactive === '1';
  const { rows } = await query<RoomRow>(
    `select ${ROOM_COLUMNS} from rooms ${includeInactive ? '' : 'where active'} order by sort_order, name`,
  );
  res.json({ rooms: rows.map(publicRoom), categories: ROOM_CATEGORIES });
});

const roomSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(60),
  category: z.enum(ROOM_CATEGORIES, { errorMap: () => ({ message: 'Choose a valid room category' }) }),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(100),
});

async function nameTaken(name: string, exceptId?: string) {
  const r = await query('select 1 from rooms where lower(name) = lower($1) and ($2::uuid is null or id <> $2)', [name, exceptId ?? null]);
  return !!r.rowCount;
}

router.post('/', requireRole('Administrator'), async (req, res) => {
  const data = roomSchema.parse(req.body);
  if (await nameTaken(data.name)) throw new HttpError(409, 'A room with that name already exists.', 'DUPLICATE');
  const room = (
    await query<RoomRow>(
      `insert into rooms (name, category, active, sort_order) values ($1, $2, $3, $4) returning ${ROOM_COLUMNS}`,
      [data.name, data.category, data.active, data.sortOrder],
    )
  ).rows[0];
  await logAudit(req, 'ROOM_CREATED', { summary: `Added ${room.category} "${room.name}".`, entityType: 'Room', entityId: room.id });
  res.status(201).json({ room: publicRoom(room) });
});

router.patch('/:id', requireRole('Administrator'), async (req, res) => {
  const id = objectId.parse(req.params.id);
  const data = roomSchema.partial().parse(req.body);
  const room = (await query<RoomRow>(`select ${ROOM_COLUMNS} from rooms where id = $1`, [id])).rows[0];
  if (!room) throw new HttpError(404, 'Room not found.', 'NOT_FOUND');

  if (data.name && data.name.toLowerCase() !== room.name.toLowerCase() && (await nameTaken(data.name, id))) {
    throw new HttpError(409, 'A room with that name already exists.', 'DUPLICATE');
  }
  if (data.active === false && room.active) {
    const today = todayIn((await getSettings()).timezone);
    const { rows } = await query<{ n: number }>(
      'select count(*)::int as n from reservations where room_id = $1 and status = any($2) and check_out > $3',
      [id, BLOCKING_STATUSES, today],
    );
    if (rows[0].n > 0) {
      throw new HttpError(
        409,
        `This room has ${rows[0].n} current or upcoming reservation(s). Move or cancel them before deactivating it.`,
        'ROOM_IN_USE',
      );
    }
  }
  const current = { name: room.name, category: room.category, active: room.active, sortOrder: room.sort_order };
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ['name', 'category', 'active', 'sortOrder'] as const) {
    if (data[k] !== undefined && data[k] !== current[k]) changes[k] = { from: current[k], to: data[k] };
  }
  const next = { ...current, ...data };
  const updated = (
    await query<RoomRow>(
      `update rooms set name = $2, category = $3, active = $4, sort_order = $5, updated_at = now() where id = $1 returning ${ROOM_COLUMNS}`,
      [id, next.name, next.category, next.active, next.sortOrder],
    )
  ).rows[0];
  if (Object.keys(changes).length) {
    await logAudit(req, 'ROOM_UPDATED', {
      summary: `Updated "${updated.name}": ${Object.entries(changes)
        .map(([k, v]) => `${k} ${v.from} → ${v.to}`)
        .join(', ')}.`,
      entityType: 'Room',
      entityId: id,
      changes,
    });
  }
  res.json({ room: publicRoom(updated) });
});

export default router;
