import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../db.js';
import { publicUser, ROLES, USER_COLUMNS, type UserRow } from '../lib/domain.js';
import { requireRole } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { BCRYPT_ROUNDS } from '../seed.js';
import { newPassword, objectId } from './_common.js';

const router = Router();
router.use(requireRole('Administrator'));

async function findUser(id: string) {
  const { rows } = await query<UserRow>(`select ${USER_COLUMNS} from users where id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Staff account not found.', 'NOT_FOUND');
  return rows[0];
}

router.get('/', async (_req, res) => {
  const { rows } = await query<UserRow>(`select ${USER_COLUMNS} from users order by role, lower(username)`);
  res.json({ users: rows.map(publicUser) });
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
  const taken = await query('select 1 from users where lower(username) = lower($1)', [data.username]);
  if (taken.rowCount) throw new HttpError(409, 'That username is already taken.', 'DUPLICATE');
  const hash = await bcrypt.hash(data.temporaryPassword, BCRYPT_ROUNDS);
  const user = (
    await query<UserRow>(
      `insert into users (name, username, role, password_hash, must_change_password) values ($1, $2, $3, $4, true)
       returning ${USER_COLUMNS}`,
      [data.name, data.username, data.role, hash],
    )
  ).rows[0];
  await logAudit(req, 'USER_CREATED', { summary: `Created ${user.role} account "${user.username}".`, entityType: 'User', entityId: user.id });
  res.status(201).json({ user: publicUser(user) });
});

const updateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(['Active', 'Inactive']).optional(),
});

async function assertNotLastAdmin(userId: string) {
  const { rows } = await query<{ n: number }>(
    `select count(*)::int as n from users where role = 'Administrator' and status = 'Active' and id <> $1`,
    [userId],
  );
  if (rows[0].n === 0) throw new HttpError(400, 'At least one active administrator account must remain.', 'LAST_ADMIN');
}

router.patch('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const data = updateSchema.parse(req.body);
  const user = await findUser(id);
  const isSelf = user.id === req.user!.id;
  if (isSelf && (data.status === 'Inactive' || (data.role && data.role !== user.role))) {
    throw new HttpError(400, 'You cannot deactivate your own account or change your own role.', 'SELF_CHANGE');
  }
  if (user.role === 'Administrator' && (data.status === 'Inactive' || data.role === 'Receptionist')) {
    await assertNotLastAdmin(id);
  }
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of ['name', 'role', 'status'] as const) {
    if (data[k] !== undefined && data[k] !== user[k]) changes[k] = { from: user[k], to: data[k] };
  }
  const next = { ...user, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.to])) } as UserRow;
  const updated = (
    await query<UserRow>(
      `update users set name = $2, role = $3, status = $4,
              token_version = token_version + $5, updated_at = now()
        where id = $1 returning ${USER_COLUMNS}`,
      [id, next.name, next.role, next.status, changes.status || changes.role ? 1 : 0], // force re-login on status/role change
    )
  ).rows[0];
  if (Object.keys(changes).length) {
    await logAudit(req, data.status === 'Inactive' ? 'USER_DEACTIVATED' : 'USER_UPDATED', {
      summary: `Updated account "${user.username}": ${Object.entries(changes)
        .map(([k, v]) => `${k} ${v.from} → ${v.to}`)
        .join(', ')}.`,
      entityType: 'User',
      entityId: user.id,
      changes,
    });
  }
  res.json({ user: publicUser(updated) });
});

const resetSchema = z.object({ temporaryPassword: newPassword });

router.post('/:id/reset-password', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const { temporaryPassword } = resetSchema.parse(req.body);
  const user = await findUser(id);
  const hash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
  const updated = (
    await query<UserRow>(
      `update users set password_hash = $2, must_change_password = true, token_version = token_version + 1, updated_at = now()
        where id = $1 returning ${USER_COLUMNS}`,
      [id, hash],
    )
  ).rows[0];
  await logAudit(req, 'PASSWORD_RESET', {
    summary: `Reset the password for "${user.username}". A password change is required at next sign-in.`,
    entityType: 'User',
    entityId: user.id,
  });
  res.json({ user: publicUser(updated) });
});

export default router;
