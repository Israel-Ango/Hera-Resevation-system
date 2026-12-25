import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

const jwtSecret = process.env.JWT_SECRET || '';
if (isProd && jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be set to a long random value (32+ characters) in production.');
}

const dbUrl = process.env.DATABASE_URL || '';
if (isProd) {
  if (!dbUrl) throw new Error('DATABASE_URL is not set. Paste your Supabase "Session pooler" connection string into it.');
  if (!/^postgres(ql)?:\/\//.test(dbUrl)) throw new Error('DATABASE_URL must start with postgresql:// (copy the Supabase "Session pooler" string).');
  if (/:\[[^\]]*\]@/.test(dbUrl)) throw new Error('The password in DATABASE_URL is wrapped in [square brackets]. Remove the brackets: use postgresql://user:PASSWORD@host, not :[PASSWORD]@.');
  if (/@db\.[a-z0-9]+\.supabase\.co/.test(dbUrl)) console.warn('[config] DATABASE_URL is the Supabase "Direct connection" address, which Render cannot reach. Use the "Session pooler" string.');
}

const sameSite = (process.env.COOKIE_SAMESITE || 'lax').toLowerCase();
if (!['lax', 'strict', 'none'].includes(sameSite)) {
  throw new Error('COOKIE_SAMESITE must be lax, strict or none.');
}

export const config = {
  nodeEnv,
  isProd,
  port: Number(process.env.PORT || 4000),
  // Supabase: Project Settings → Database → Connection string → "Session pooler".
  databaseUrl: process.env.DATABASE_URL || 'postgres://postgres:postgres@127.0.0.1:54329/hera',
  // SSL is used automatically for any non-local database; set DATABASE_SSL=false/true to override.
  databaseSsl: process.env.DATABASE_SSL === undefined ? undefined : process.env.DATABASE_SSL === 'true',
  jwtSecret: jwtSecret || 'dev-only-insecure-secret-do-not-use-in-production',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  cookieSameSite: sameSite as 'lax' | 'strict' | 'none',
  // SameSite=None requires Secure; production always uses Secure cookies.
  cookieSecure: isProd || sameSite === 'none',
  sessionHours: Number(process.env.SESSION_HOURS || 12),
  trustProxy: process.env.TRUST_PROXY === '1',
  initial: {
    adminUsername: process.env.INITIAL_ADMIN_USERNAME || 'Administrator',
    adminPassword: process.env.INITIAL_ADMIN_PASSWORD || 'Admin',
    receptionistUsername: process.env.INITIAL_RECEPTIONIST_USERNAME || 'Receptionist',
    receptionistPassword: process.env.INITIAL_RECEPTIONIST_PASSWORD || 'Password',
  },
};
