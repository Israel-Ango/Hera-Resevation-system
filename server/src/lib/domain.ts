import { query, type Queryable } from '../db.js';

// ---------- Constants ----------
export const ROLES = ['Administrator', 'Receptionist'] as const;
export type Role = (typeof ROLES)[number];

export const ROOM_CATEGORIES = ['Deluxe Room', 'Executive Room', 'Business Suite', 'Presidential Suite'] as const;

export const STATUSES = ['Reserved', 'Checked In', 'Checked Out', 'Cancelled'] as const;
export type ReservationStatus = (typeof STATUSES)[number];

/** Statuses that occupy a room for the reservation's dates. */
export const BLOCKING_STATUSES: ReservationStatus[] = ['Reserved', 'Checked In'];

// ---------- Users ----------
export interface UserRow {
  id: string;
  name: string;
  username: string;
  password_hash?: string;
  role: Role;
  status: 'Active' | 'Inactive';
  must_change_password: boolean;
  token_version: number;
  last_login: Date | null;
  created_at: Date;
}

export const USER_COLUMNS = 'id, name, username, role, status, must_change_password, token_version, last_login, created_at';

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    status: u.status,
    mustChangePassword: u.must_change_password,
    lastLogin: u.last_login,
    createdAt: u.created_at,
  };
}

// ---------- Rooms ----------
export interface RoomRow {
  id: string;
  name: string;
  category: (typeof ROOM_CATEGORIES)[number];
  active: boolean;
  sort_order: number;
}

export function publicRoom(r: RoomRow) {
  return { id: r.id, name: r.name, category: r.category, active: r.active, sortOrder: r.sort_order };
}

// ---------- Guests ----------
export interface GuestRow {
  id: string;
  full_name: string;
  phone: string;
  phone_normalized: string;
  email: string | null;
  created_at: Date;
}

export function normalizePhone(p: string) {
  const trimmed = p.trim();
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}

export function publicGuest(g: GuestRow) {
  return { id: g.id, fullName: g.full_name, phone: g.phone, email: g.email || null, createdAt: g.created_at };
}

// ---------- Settings ----------
export interface SettingsRow {
  hotel_name: string;
  timezone: string;
  check_in_time: string;
  check_out_time: string;
  allow_same_day_turnover: boolean;
}

export async function getSettings(client?: Queryable): Promise<SettingsRow> {
  const { rows } = await query<SettingsRow>(
    `insert into settings (key) values ('global') on conflict (key) do update set key = excluded.key
     returning hotel_name, timezone, check_in_time, check_out_time, allow_same_day_turnover`,
    [],
    client,
  );
  return rows[0];
}

export function publicSettings(s: SettingsRow) {
  return {
    hotelName: s.hotel_name,
    timezone: s.timezone,
    checkInTime: s.check_in_time,
    checkOutTime: s.check_out_time,
    allowSameDayTurnover: s.allow_same_day_turnover,
  };
}

// ---------- Reservations ----------
/** Select list producing everything reservationDTO needs. Alias the reservation table as r. */
export const RESERVATION_SELECT = `
  select r.id, r.reference, r.check_in, r.check_out, (r.check_out - r.check_in) as nights,
         r.number_of_guests, r.notes, r.status, r.cancellation_reason, r.created_at, r.updated_at,
         json_build_object('id', g.id, 'fullName', g.full_name, 'phone', g.phone, 'email', g.email) as guest,
         json_build_object('id', rm.id, 'name', rm.name, 'category', rm.category, 'active', rm.active) as room,
         json_build_object('id', cu.id, 'name', cu.name, 'username', cu.username) as created_by_user,
         json_build_object('id', uu.id, 'name', uu.name, 'username', uu.username) as updated_by_user
    from reservations r
    join guests g on g.id = r.guest_id
    join rooms rm on rm.id = r.room_id
    join users cu on cu.id = r.created_by
    join users uu on uu.id = r.updated_by`;

export interface StatusHistoryRow {
  status: ReservationStatus;
  changed_at: Date;
  note: string | null;
  changed_by_user: { id: string; name: string; username: string } | null;
}

export function reservationDTO(r: Record<string, any>, history: StatusHistoryRow[] = []) {
  return {
    id: r.id as string,
    reference: r.reference as string,
    guest: { ...r.guest, email: r.guest.email || null } as { id: string; fullName: string; phone: string; email: string | null },
    room: r.room as { id: string; name: string; category: string; active: boolean },
    checkIn: r.check_in as string,
    checkOut: r.check_out as string,
    nights: r.nights as number,
    numberOfGuests: (r.number_of_guests ?? null) as number | null,
    notes: (r.notes || '') as string,
    status: r.status as ReservationStatus,
    cancellationReason: (r.cancellation_reason || null) as string | null,
    statusHistory: history.map((h) => ({ status: h.status, changedBy: h.changed_by_user, changedAt: h.changed_at, note: h.note || null })),
    createdBy: r.created_by_user,
    updatedBy: r.updated_by_user,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export type ReservationDTO = ReturnType<typeof reservationDTO>;

/** One reservation with its full status history, or null. */
export async function loadReservation(id: string, client?: Queryable): Promise<ReservationDTO | null> {
  const { rows } = await query(`${RESERVATION_SELECT} where r.id = $1`, [id], client);
  if (!rows[0]) return null;
  const history = await query<StatusHistoryRow>(
    `select h.status, h.changed_at, h.note,
            json_build_object('id', u.id, 'name', u.name, 'username', u.username) as changed_by_user
       from reservation_status_history h join users u on u.id = h.changed_by
      where h.reservation_id = $1 order by h.changed_at, h.id`,
    [id],
    client,
  );
  return reservationDTO(rows[0], history.rows);
}
