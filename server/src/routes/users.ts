import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User, publicUser, ROLES } from '../models/User.js';
import { requireRole } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { BCRYPT_ROUNDS } from '../seed.js';
import { newPassword, objectId } from './_common.js';

const router = Router();
router.use(requireRole('Administrator'));

router.get('/', async (_req, res) => {
  const users = await User.find().sort({ role: 1, username: 1 });
  res.json({ users: users.map(publicUser) });
});

const createSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(100),
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(50)
    .regex(/^[A-Za-z0-9._-]+$/, 'Username may only contain letters, numbers, dots, dashes and underscores'),
  role: z.enum(ROLES).default('Receptionist'),
  temporaryPassword: newPassword,
});

router.post('/', async (req, res) => {
  const data = createSchema.parse(req.body);
  if (await User.exists({ usernameLower: data.username.toLowerCase() })) {
    throw new HttpError(409, 'That username is already taken.', 'DUPLICATE');
  }
  const user = await User.create({
    name: data.name,
    username: data.username,
    role: data.role,
    passwordHash: await bcrypt.hash(data.temporaryPassword, BCRYPT_ROUNDS),
    mustChangePassword: true,
  });
  await logAudit(req, 'USER_CREATED', {
    summary: `Created ${user.role} account "${user.username}".`,
    entityType: 'User',
    entityId: user._id,
  });
  res.status(201).json({ user: publicUser(user) });
});

const updateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(['Active', 'Inactive']).optional(),
});

async function assertNotLastAdmin(userId: string) {
  const others = await User.countDocuments({ role: 'Administrator', status: 'Active', _id: { $ne: userId } });
  if (others === 0) throw new HttpError(400, 'At least one active administrator account must remain.', 'LAST_ADMIN');
}

router.patch('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const data = updateSchema.parse(req.body);
  const user = await User.findById(id);
  if (!user) throw new HttpError(404, 'Staff account not found.', 'NOT_FOUND');
  const isSelf = user._id.equals(req.user!._id);
  if (isSelf && (data.status === 'Inactive' || (data.role && data.role !== user.role))) {
    throw new HttpError(400, 'You cannot deactivate your own account or change your own role.', 'SELF_CHANGE');
  }
  if (user.role === 'Administrator' && (data.status === 'Inactive' || data.role === 'Receptionist')) {
    await assertNotLastAdmin(id);
  }
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ['name', 'role', 'status'] as const) {
    if (data[k] !== undefined && data[k] !== user[k]) {
      changes[k] = { from: user[k], to: data[k] };
      (user as any)[k] = data[k];
    }
  }
  if (changes.status || changes.role) user.tokenVersion += 1; // force re-login
  await user.save();
  if (Object.keys(changes).length) {
    await logAudit(req, data.status === 'Inactive' ? 'USER_DEACTIVATED' : 'USER_UPDATED', {
      summary: `Updated account "${user.username}": ${Object.entries(changes)
        .map(([k, v]) => `${k} ${v.from} → ${v.to}`)
        .join(', ')}.`,
      entityType: 'User',
      entityId: user._id,
      changes,
    });
  }
  res.json({ user: publicUser(user) });
});

const resetSchema = z.object({ temporaryPassword: newPassword });

router.post('/:id/reset-password', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const { temporaryPassword } = resetSchema.parse(req.body);
  const user = await User.findById(id);
  if (!user) throw new HttpError(404, 'Staff account not found.', 'NOT_FOUND');
  user.passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
  user.mustChangePassword = true;
  user.tokenVersion += 1;
  await user.save();
  await logAudit(req, 'PASSWORD_RESET', {
    summary: `Reset the password for "${user.username}". A password change is required at next sign-in.`,
    entityType: 'User',
    entityId: user._id,
  });
  res.json({ user: publicUser(user) });
});

export default router;
