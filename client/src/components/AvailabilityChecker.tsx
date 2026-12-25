import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck2 } from 'lucide-react';
import { Card, CardHeader, Input, Field, Select, Spinner, ErrorState, Badge } from '@/components/ui';
import { useBase } from '@/auth/AuthContext';
import { useHotelToday } from '@/lib/hooks';
import { api } from '@/lib/api';
import { addDays, isValidDate, nightsLabel, fmtDate } from '@/lib/dates';
import { ROOM_CATEGORIES, type AvailabilityResult } from '@/lib/types';
import { cn } from '@/lib/utils';

export function AvailabilityChecker({ title = 'Rooms available for selected dates' }: { title?: string }) {
  const base = useBase();
  const today = useHotelToday();
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addDays(today, 1));
  const [category, setCategory] = useState('');
  const valid = isValidDate(checkIn) && isValidDate(checkOut) && checkOut > checkIn;

  const q = useQuery({
    queryKey: ['availability', checkIn, checkOut, category],
    queryFn: () => api.get<AvailabilityResult>('/availability', { checkIn, checkOut, category }),
    enabled: valid,
  });

  return (
    <Card>
      <CardHeader
        title={<span className="flex items-center gap-2"><CalendarCheck2 className="size-4 text-gold-600" /> {title}</span>}
        subtitle={q.data ? `${q.data.availableCount} of ${q.data.rooms.length} available · ${nightsLabel(q.data.nights)}` : undefined}
      />
      <div className="grid gap-3 border-b border-ink-100 p-4 sm:grid-cols-3">
        <Field label="Check-in" htmlFor="av-in">
          <Input id="av-in" type="date" value={checkIn} onChange={(e) => { setCheckIn(e.target.value); if (isValidDate(e.target.value) && checkOut <= e.target.value) setCheckOut(addDays(e.target.value, 1)); }} />
        </Field>
        <Field label="Check-out" htmlFor="av-out" error={!valid && isValidDate(checkIn) ? 'Must be after check-in' : undefined}>
          <Input id="av-out" type="date" value={checkOut} min={isValidDate(checkIn) ? addDays(checkIn, 1) : undefined} onChange={(e) => setCheckOut(e.target.value)} />
        </Field>
        <Field label="Category" htmlFor="av-cat">
          <Select id="av-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {ROOM_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
      </div>
      {!valid ? <p className="p-4 text-sm text-ink-600">Choose a check-out date after the check-in date.</p> : q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <ul className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-3">
          {q.data!.rooms.map((r) => (
            <li key={r.id} className={cn('rounded-lg border px-3 py-2.5 text-sm', r.available ? 'border-emerald-200 bg-emerald-50/50' : 'border-ink-100 bg-ink-50/50')}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-ink-900">{r.name}</p>
                  <p className="text-xs text-ink-600">{r.category}</p>
                </div>
                {r.available ? (
                  <Link to={`${base}/reservations/new?roomId=${r.id}&checkIn=${checkIn}&checkOut=${checkOut}`} className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700">Book</Link>
                ) : <Badge tone="red">Booked</Badge>}
              </div>
              {!r.available && (
                <p className="mt-1 text-xs text-ink-600">
                  {r.conflicts.map((c) => `${c.guestName} · ${fmtDate(c.checkIn, { day: 'numeric', month: 'short' })}–${fmtDate(c.checkOut, { day: 'numeric', month: 'short' })}`).join('; ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
