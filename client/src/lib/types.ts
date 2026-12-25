export type Role = 'Administrator' | 'Receptionist';
export type ReservationStatus = 'Reserved' | 'Checked In' | 'Checked Out' | 'Cancelled';
export const STATUSES: ReservationStatus[] = ['Reserved', 'Checked In', 'Checked Out', 'Cancelled'];
export const ROOM_CATEGORIES = ['Deluxe Room', 'Executive Room', 'Business Suite', 'Presidential Suite'] as const;
export type RoomCategory = (typeof ROOM_CATEGORIES)[number];

export interface User {
  id: string;
  name: string;
  username: string;
  role: Role;
  status: 'Active' | 'Inactive';
  mustChangePassword: boolean;
  lastLogin: string | null;
  createdAt: string;
}

export interface Room {
  id: string;
  name: string;
  category: RoomCategory;
  active: boolean;
  sortOrder: number;
}

export interface Guest {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  createdAt: string;
  reservationCount?: number;
  lastCheckIn?: string | null;
}

export interface UserRef {
  id: string;
  name?: string;
  username?: string;
}

export interface Reservation {
  id: string;
  reference: string;
  guest: { id: string; fullName: string; phone: string; email: string | null };
  room: { id: string; name: string; category: RoomCategory; active: boolean };
  checkIn: string;
  checkOut: string;
  nights: number;
  numberOfGuests: number | null;
  notes: string;
  status: ReservationStatus;
  cancellationReason: string | null;
  statusHistory: { status: ReservationStatus; changedBy: UserRef | null; changedAt: string; note: string | null }[];
  createdBy: UserRef | null;
  updatedBy: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface Paged {
  total: number;
  page: number;
  pages: number;
}

export interface Conflict {
  id: string;
  reference: string;
  guestName: string | null;
  checkIn: string;
  checkOut: string;
  status: ReservationStatus;
}

export interface AvailabilityResult {
  checkIn: string;
  checkOut: string;
  nights: number;
  availableCount: number;
  rooms: (Room & { available: boolean; conflicts: Conflict[] })[];
}

export interface DashboardSummary {
  today: string;
  totalUnits: number;
  occupiedNow: number;
  bookedTonight: number;
  availableTonight: number;
  counts: { reserved: number; checkedIn: number; checkedOut: number; cancelled: number; active: number; total: number; upcoming: number };
  arrivalsToday: Reservation[];
  departuresToday: Reservation[];
  overdueDepartures: Reservation[];
  inHouse: Reservation[];
  upcoming: Reservation[];
  recent: Reservation[];
}

export interface Settings {
  hotelName: string;
  timezone: string;
  checkInTime: string;
  checkOutTime: string;
  allowSameDayTurnover: boolean;
}

export interface AuditLogEntry {
  id: string;
  user: string | null;
  username: string | null;
  role: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  reference: string | null;
  summary: string;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  ip: string | null;
  createdAt: string;
}
