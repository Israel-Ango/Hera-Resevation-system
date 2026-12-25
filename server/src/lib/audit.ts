import type { Request } from 'express';
import { query } from '../db.js';

type Actor = { id: string; username: string; role: string };

export async function logAudit(
  req: Request | null,
  action: string,
  opts: {
    summary: string;
    entityType?: string;
    entityId?: string | null;
    reference?: string | null;
    changes?: unknown;
    actor?: Actor | null;
  },
) {
  const actor = opts.actor !== undefined ? opts.actor : (req?.user ?? null);
  try {
    await query(
      `insert into audit_logs (user_id, username, role, action, entity_type, entity_id, reference, summary, changes, ip)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        actor?.id ?? null,
        actor?.username ?? null,
        actor?.role ?? null,
        action,
        opts.entityType ?? null,
        opts.entityId ?? null,
        opts.reference ?? null,
        opts.summary,
        opts.changes === undefined || opts.changes === null ? null : JSON.stringify(opts.changes),
        req?.ip ?? null,
      ],
    );
  } catch (err) {
    // Never fail the user's request because the audit write failed, but make it visible.
    console.error('[audit] failed to write log', err);
  }
}
