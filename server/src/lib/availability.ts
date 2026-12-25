import { query, type Queryable } from '../db.js';
import { BLOCKING_STATUSES, getSettings } from './domain.js';

export interface Conflict {
  id: string;
  reference: string;
  room_id: string;
  guest_name: string;
  check_in: string;
  check_out: string;
  status: string;
}

/**
 * Active reservations overlapping [checkIn, checkOut). Check-in is inclusive and
 * check-out exclusive. If same-day turnover is disabled in settings, a departure
 * on the arrival date also conflicts. Pass roomId to check one room.
 */
export async function findConflicts(
  opts: { roomId?: string; checkIn: string; checkOut: string; excludeId?: string },
  client?: Queryable,
): Promise<Conflict[]> {
  const settings = await getSettings(client);
  const { rows } = await query<Conflict>(
    `select r.id, r.reference, r.room_id, g.full_name as guest_name, r.check_in, r.check_out, r.status
       from reservations r join guests g on g.id = r.guest_id
      where r.status = any($1)
        and r.check_in < $3
        and (case when $4 then r.check_out > $2 else r.check_out >= $2 end)
        and ($5::uuid is null or r.room_id = $5)
        and ($6::uuid is null or r.id <> $6)
      order by r.check_in`,
    [BLOCKING_STATUSES, opts.checkIn, opts.checkOut, settings.allow_same_day_turnover, opts.roomId ?? null, opts.excludeId ?? null],
    client,
  );
  return rows;
}

/**
 * Serialises "check availability then write" for one room across every server
 * instance, for the rest of the current transaction. The database's exclusion
 * constraint is the final guarantee; this lock just makes the error friendly.
 */
export async function lockRoom(client: Queryable, roomId: string) {
  await query(`select pg_advisory_xact_lock(hashtext('room:' || $1))`, [roomId], client);
}
