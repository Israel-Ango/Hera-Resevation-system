import { Router } from 'express';
import { z } from 'zod';
import { Room, publicRoom, ROOM_CATEGORIES } from '../models/Room.js';
import { Reservation, BLOCKING_STATUSES } from '../models/Reservation.js';
import { getSettings } from '../models/Setting.js';
import { requireRole, isAdmin } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { parseDate, todayIn } from '../lib/dates.js';
import { objectId } from './_common.js';

const router = Router();

router.get('/', async (req, res) => {
  const includeInactive = isAdmin(req) && req.query.includeInactive === '1';
  const rooms = await Room.find(includeInactive ? {} : { active: true }).sort({ sortOrder: 1, name: 1 });
  res.json({ rooms: rooms.map(publicRoom), categories: ROOM_CATEGORIES });
});

const roomSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(60),
  category: z.enum(ROOM_CATEGORIES, { errorMap: () => ({ message: 'Choose a valid room category' }) }),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(100),
});

router.post('/', requireRole('Administrator'), async (req, res) => {
  const data = roomSchema.parse(req.body);
  if (await Room.exists({ nameLower: data.name.toLowerCase() })) {
    throw new HttpError(409, 'A room with that name already exists.', 'DUPLICATE');
  }
  const room = await Room.create(data);
  await logAudit(req, 'ROOM_CREATED', {
    summary: `Added ${room.category} "${room.name}".`,
    entityType: 'Room',
    entityId: room._id,
  });
  res.status(201).json({ room: publicRoom(room) });
});

router.patch('/:id', requireRole('Administrator'), async (req, res) => {
  const id = objectId.parse(req.params.id);
  const data = roomSchema.partial().parse(req.body);
  const room = await Room.findById(id);
  if (!room) throw new HttpError(404, 'Room not found.', 'NOT_FOUND');

  if (data.name && data.name.toLowerCase() !== room.nameLower) {
    if (await Room.exists({ nameLower: data.name.toLowerCase(), _id: { $ne: id } })) {
      throw new HttpError(409, 'A room with that name already exists.', 'DUPLICATE');
    }
  }
  if (data.active === false && room.active) {
    const settings = await getSettings();
    const today = parseDate(todayIn(settings.timezone));
    const upcoming = await Reservation.countDocuments({
      room: id,
      status: { $in: BLOCKING_STATUSES },
      checkOut: { $gt: today },
    });
    if (upcoming > 0) {
      throw new HttpError(
        409,
        `This room has ${upcoming} current or upcoming reservation(s). Move or cancel them before deactivating it.`,
        'ROOM_IN_USE',
      );
    }
  }
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ['name', 'category', 'active', 'sortOrder'] as const) {
    if (data[k] !== undefined && data[k] !== room[k]) {
      changes[k] = { from: room[k], to: data[k] };
      (room as any)[k] = data[k];
    }
  }
  await room.save();
  if (Object.keys(changes).length) {
    await logAudit(req, 'ROOM_UPDATED', {
      summary: `Updated "${room.name}": ${Object.entries(changes)
        .map(([k, v]) => `${k} ${v.from} → ${v.to}`)
        .join(', ')}.`,
      entityType: 'Room',
      entityId: room._id,
      changes,
    });
  }
  res.json({ room: publicRoom(room) });
});

export default router;
