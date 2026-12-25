import type { Request } from 'express';
import type { Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';

export async function logAudit(
  req: Request | null,
  action: string,
  opts: {
    summary: string;
    entityType?: string;
    entityId?: Types.ObjectId | string | null;
    reference?: string | null;
    changes?: unknown;
    actor?: { _id: Types.ObjectId; username: string; role: string } | null;
  },
) {
  const actor = opts.actor ?? req?.user ?? null;
  try {
    await AuditLog.create({
      user: actor?._id ?? null,
      username: actor?.username ?? null,
      role: actor?.role ?? null,
      action,
      entityType: opts.entityType ?? null,
      entityId: opts.entityId ?? null,
      reference: opts.reference ?? null,
      summary: opts.summary,
      changes: opts.changes ?? null,
      ip: req?.ip ?? null,
    });
  } catch (err) {
    // Never fail the user's request because the audit write failed, but make it visible.
    console.error('[audit] failed to write log', err);
  }
}
