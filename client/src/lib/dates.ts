const DAY = 86_400_000;

export function parse(s: string) {
  return new Date(`${s}T00:00:00Z`);
}

export function addDays(s: string, n: number) {
  return new Date(parse(s).getTime() + n * DAY).toISOString().slice(0, 10);
}

export function nightsBetween(a: string, b: string) {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / DAY);
}

export function isValidDate(s: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime()) && parse(s).toISOString().slice(0, 10) === s;
}

/** Local "today" as a fallback before the server's hotel date is known. */
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDate(s: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!s) return '—';
  return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(parse(s));
}

export function fmtDay(s: string) {
  return fmtDate(s, { weekday: 'short', day: 'numeric', month: 'short' });
}

export function fmtDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

export function nightsLabel(n: number) {
  return `${n} night${n === 1 ? '' : 's'}`;
}
