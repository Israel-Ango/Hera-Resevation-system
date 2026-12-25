import type { Request, Response, NextFunction, CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { USER_COLUMNS, type UserRow, type Role } from '../lib/domain.js';
import { HttpError } from '../lib/errors.js';

export const SESSION_COOKIE = 'hera_session';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRow;
    }
  }
}

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
  };
}

export function issueSession(res: Response, user: UserRow) {
  const token = jwt.sign({ sub: user.id, v: user.token_version }, config.jwtSecret, {
    expiresIn: `${config.sessionHours}h`,
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: config.sessionHours * 3600_000 });
}

export function clearSession(res: Response) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

/** Verifies the session cookie and loads a fresh user record on every request. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) throw new HttpError(401, 'Please sign in to continue.', 'UNAUTHENTICATED');
  let payload: { sub: string; v: number };
  try {
    payload = jwt.verify(token, config.jwtSecret) as typeof payload;
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
  }
  const { rows } = await query<UserRow>(`select ${USER_COLUMNS} from users where id = $1`, [payload.sub]).catch(() => ({ rows: [] as UserRow[] }));
  const user = rows[0];
  if (!user || user.token_version !== payload.v) {
    throw new HttpError(401, 'Your session is no longer valid. Please sign in again.', 'UNAUTHENTICATED');
  }
  if (user.status !== 'Active') {
    throw new HttpError(403, 'This account has been deactivated.', 'ACCOUNT_INACTIVE');
  }
  req.user = user;
  next();
}

/** Blocks everything except password change until a temporary password is replaced. */
export function requirePasswordChanged(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.must_change_password) {
    throw new HttpError(403, 'You must change your password before continuing.', 'PASSWORD_CHANGE_REQUIRED');
  }
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw new HttpError(403, 'You do not have permission to perform this action.', 'FORBIDDEN');
    }
    next();
  };
}

/**
 * CSRF defence: state-changing requests must carry a custom header. Browsers
 * will not send it cross-origin unless CORS explicitly allows that origin.
 */
export function requireCsrfHeader(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'HeraHospitality') {
    throw new HttpError(403, 'Missing request verification header.', 'CSRF');
  }
  next();
}

export const isAdmin = (req: Request) => req.user?.role === 'Administrator';
