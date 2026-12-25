import { randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import { Room } from '../models/Room.js';
import { HttpError } from './errors.js';

const LOCK_TTL_MS = 10_000;
const WAIT_MS = 6_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Serialises "check availability then write" for a single room across all
 * server instances, using an atomic conditional update on the Room document.
 * This works on standalone MongoDB as well as replica sets / Atlas.
 */
export async function withRoomLock<T>(roomId: Types.ObjectId | string, fn: () => Promise<T>): Promise<T> {
  const token = randomUUID();
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const now = new Date();
    const res = await Room.updateOne(
      { _id: roomId, lockExpires: { $not: { $gt: now } } },
      { $set: { lockToken: token, lockExpires: new Date(now.getTime() + LOCK_TTL_MS) } },
    );
    if (res.modifiedCount === 1) break;
    if (res.matchedCount === 0 && !(await Room.exists({ _id: roomId }))) {
      throw new HttpError(404, 'Room not found.', 'ROOM_NOT_FOUND');
    }
    if (Date.now() > deadline) {
      throw new HttpError(503, 'Another booking for this room is being saved. Please try again.', 'ROOM_BUSY');
    }
    await sleep(25 + Math.random() * 50);
  }
  try {
    return await fn();
  } finally {
    await Room.updateOne({ _id: roomId, lockToken: token }, { $unset: { lockToken: 1, lockExpires: 1 } });
  }
}
