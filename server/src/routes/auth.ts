import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { publicUser, USER_COLUMNS, type UserRow } from '../lib/domain.js';
import { authenticate, issueSession, clearSession } from '../middleware/auth.js';
import { HttpError } from '../lib/errors.js';
import { logAudit } from '../lib/audit.js';
import { BCRYPT_ROUNDS } from '../seed.js';
import { newPassword } from './_common.js';

const router = Router();

// A valid bcrypt hash used to keep response timing similar for unknown usernames.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser', 10);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip}|${String(req.body?.username || '').toLowerCase()}`,
  message: { error: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.', code: 'RATE_LIMITED' },
});

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(50),
  password: z.string().min(1, 'Password is required').max(128),
});

router.post('/login', loginLimiter, async (req, res) => {
  const { username, password } = loginSchema.parse(req.body);
  const { rows } = await query<UserRow>(`select ${USER_COLUMNS}, password_hash from users where lower(username) = lower($1)`, [username]);
  const user = rows[0];
  const ok = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
  if (!user || !ok) {
    await logAudit(req, 'LOGIN_FAILED', { summary: `Failed sign-in attempt for username "${username}".`, actor: null });
    throw new HttpError(401, 'Incorrect username or password.', 'INVALID_CREDENTIALS');
  }
  if (user.status !== 'Active') {
    throw new HttpError(403, 'This account has been deactivated. Contact the administrator.', 'ACCOUNT_INACTIVE');
  }
  const updated = (await query<UserRow>(`update users set last_login = now() where id = $1 returning ${USER_COLUMNS}`, [user.id])).rows[0];
  issueSession(res, updated);
  await logAudit(req, 'LOGIN', { summary: `${user.username} signed in.`, actor: user, entityType: 'User', entityId: user.id });
  res.json({ user: publicUser(updated) });
});

router.post('/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

router.get('/me', authenticate, (req, res) => {
  res.json({ user: publicUser(req.user!) });
});

const changeSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword,
});

router.post('/change-password', authenticate, async (req, res) => {
  const { currentPassword, newPassword: next } = changeSchema.parse(req.body);
  const me = req.user!;
  const { rows } = await query<{ password_hash: string }>('select password_hash from users where id = $1', [me.id]);
  if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
    throw new HttpError(400, 'Your current password is incorrect.', 'INVALID_PASSWORD');
  }
  if (await bcrypt.compare(next, rows[0].password_hash)) {
    throw new HttpError(400, 'The new password must be different from the current one.', 'SAME_PASSWORD');
  }
  if (next.toLowerCase().includes(me.username.toLowerCase())) {
    throw new HttpError(400, 'The new password must not contain your username.', 'WEAK_PASSWORD');
  }
  const hash = await bcrypt.hash(next, BCRYPT_ROUNDS);
  // token_version bump signs out the user's other sessions.
  const updated = (
    await query<UserRow>(
      `update users set password_hash = $2, must_change_password = false, token_version = token_version + 1, updated_at = now()
        where id = $1 returning ${USER_COLUMNS}`,
      [me.id, hash],
    )
  ).rows[0];
  issueSession(res, updated);
  await logAudit(req, 'PASSWORD_CHANGED', { summary: `${me.username} changed their password.`, entityType: 'User', entityId: me.id });
  res.json({ user: publicUser(updated) });
});

export default router;
