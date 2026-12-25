import { z } from 'zod';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DAY_MS = 86_400_000;

/** A calendar date string (YYYY-MM-DD), stored in Postgres as DATE. */
export const dateOnly = z
  .string({ required_error: 'Date is required' })
  .regex(DATE_RE, 'Use the format YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'Not a valid calendar date');

const toMs = (s: string) => new Date(`${s}T00:00:00.000Z`).getTime();

export function addDays(s: string, n: number): string {
  return new Date(toMs(s) + n * DAY_MS).toISOString().slice(0, 10);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((toMs(checkOut) - toMs(checkIn)) / DAY_MS);
}

/** Today's calendar date in the hotel's time zone. */
export function todayIn(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
