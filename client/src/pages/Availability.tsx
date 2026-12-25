import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Card, CardHeader, PageHeader, Spinner, ErrorState, Select, Input } from '@/components/ui';
import { AvailabilityChecker } from '@/components/AvailabilityChecker';
import { useBase } from '@/auth/AuthContext';
import { useHotelToday } from '@/lib/hooks';
import { api } from '@/lib/api';
import { addDays, fmtDate, nightsBetween, nightsLabel, isValidDate } from '@/lib/dates';
import type { Reservation, Room, ReservationStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

interface CalendarData { from: string; to: string; days: number; today: string; rooms: Room[]; reservations: Reservation[] }

const barStyles: Record<ReservationStatus, string> = {
  Reserved: 'bg-ink-700 text-white hover:bg-ink-800',
  'Checked In': 'bg-gold-500 text-ink-950 hover:bg-gold-600',
  'Checked Out': 'bg-stone-300 text-stone-700 hover:bg-stone-400',
  Cancelled: 'bg-red-100 text-red-700',
};

export default function AvailabilityPage() {
  const base = useBase();
  const navigate = useNavigate();
  const today = useHotelToday();
  const [from, setFrom] = useState(addDays(today, -1));
  const [days, setDays] = useState(14);

  const q = useQuery({
    queryKey: ['calendar', from, days],
    queryFn: () => api.get<CalendarData>('/availability/calendar', { from, days }),
    placeholderData: keepPreviousData,
  });
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const colW = days > 21 ? 36 : 56;

  return (
    <>
      <PageHeader title="Room availability" subtitle="Timeline of all accommodation units. Each block covers the nights booked; the check-out day is free for the next guest." />
      <Card className="mb-6">
        <CardHeader
          title="Occupancy timeline"
          subtitle={q.data ? `${fmtDate(q.data.from)} – ${fmtDate(addDays(q.data.to, -1))}` : undefined}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setFrom(addDays(from, -Math.max(7, Math.floor(days / 2))))} aria-label="Earlier"><ChevronLeft className="size-4" /></Button>
              <Button size="sm" variant="outline" onClick={() => setFrom(addDays(today, -1))}>Today</Button>
              <Button size="sm" variant="outline" onClick={() => setFrom(addDays(from, Math.max(7, Math.floor(days / 2))))} aria-label="Later"><ChevronRight className="size-4" /></Button>
              <Input type="date" className="h-8 w-40 text-xs" value={from} onChange={(e) => isValidDate(e.target.value) && setFrom(e.target.value)} aria-label="Start date" />
              <Select className="h-8 w-28 text-xs" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Window">
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={31}>31 days</option>
              </Select>
            </div>
          }
        />
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
          <div className="overflow-x-auto">
            <div style={{ minWidth: 150 + days * colW }} className={cn(q.isFetching && 'opacity-70 transition-opacity')}>
              <div className="flex border-b border-ink-100 bg-ink-50/60">
                <div className="sticky left-0 z-10 w-[150px] shrink-0 border-r border-ink-100 bg-ink-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-ink-600">Room</div>
                {dates.map((d) => {
                  const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
                  return (
                    <div key={d} style={{ width: colW }} className={cn('shrink-0 border-r border-ink-100/60 py-1.5 text-center text-[11px] leading-tight', d === q.data!.today ? 'bg-gold-100 font-semibold text-gold-700' : wd === 0 || wd === 6 ? 'text-ink-700' : 'text-ink-600')}>
                      <div>{fmtDate(d, { weekday: 'short' })}</div>
                      <div className="text-sm font-medium">{fmtDate(d, { day: 'numeric' })}</div>
                      {days <= 14 && <div className="text-[10px] opacity-70">{fmtDate(d, { month: 'short' })}</div>}
                    </div>
                  );
                })}
              </div>
              {q.data!.rooms.map((room) => {
                const bookings = q.data!.reservations.filter((r) => r.room.id === room.id);
                const booked = new Set<string>();
                for (const b of bookings) if (b.status !== 'Checked Out') for (let i = 0; i < b.nights; i++) booked.add(addDays(b.checkIn, i));
                return (
                  <div key={room.id} className="relative flex border-b border-ink-100/70">
                    <div className="sticky left-0 z-10 w-[150px] shrink-0 border-r border-ink-100 bg-white px-3 py-2">
                      <p className="text-sm font-medium text-ink-900">{room.name}</p>
                      <p className="text-[11px] text-ink-600">{room.category}</p>
                    </div>
                    {dates.map((d) => (
                      <button
                        key={d}
                        style={{ width: colW }}
                        onClick={() => !booked.has(d) && navigate(`${base}/reservations/new?roomId=${room.id}&checkIn=${d}&checkOut=${addDays(d, 1)}`)}
                        disabled={booked.has(d) || d < q.data!.today}
                        title={booked.has(d) ? undefined : d < q.data!.today ? undefined : `Book ${room.name} from ${fmtDate(d)}`}
                        className={cn('h-14 shrink-0 border-r border-ink-100/50', d === q.data!.today && 'bg-gold-100/40', !booked.has(d) && d >= q.data!.today && 'bg-emerald-50/40 hover:bg-emerald-100/70')}
                        aria-label={booked.has(d) ? `${room.name} booked on ${d}` : `${room.name} available on ${d}`}
                      />
                    ))}
                    {bookings.map((b) => {
                      const start = b.checkIn < from ? from : b.checkIn;
                      const end = b.checkOut > q.data!.to ? q.data!.to : b.checkOut;
                      const offset = nightsBetween(from, start);
                      const span = nightsBetween(start, end);
                      if (span <= 0) return null;
                      return (
                        <Link
                          key={b.id}
                          to={`${base}/reservations/${b.id}`}
                          style={{ left: 150 + offset * colW + 3, width: span * colW - 6 }}
                          className={cn('absolute top-2 flex h-10 flex-col justify-center overflow-hidden rounded-md px-2 text-left text-xs shadow-sm transition-colors', barStyles[b.status], b.checkIn < from && 'rounded-l-none', b.checkOut > q.data!.to && 'rounded-r-none')}
                          title={`${b.guest.fullName} · ${b.reference}\n${fmtDate(b.checkIn)} → ${fmtDate(b.checkOut)} (${nightsLabel(b.nights)})\n${b.status}`}
                        >
                          <span className="truncate font-medium">{b.guest.fullName}</span>
                          {span * colW > 90 && <span className="truncate opacity-80">{nightsLabel(b.nights)} · {b.status}</span>}
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-4 px-5 py-3 text-xs text-ink-700">
          <Legend className="bg-emerald-50 ring-1 ring-emerald-200">Available (click to book)</Legend>
          <Legend className="bg-ink-700">Reserved</Legend>
          <Legend className="bg-gold-500">Checked in</Legend>
          <Legend className="bg-stone-300">Checked out</Legend>
          <Legend className="bg-gold-100 ring-1 ring-gold-300">Today</Legend>
        </div>
      </Card>
      <AvailabilityChecker title="Check a date range" />
    </>
  );
}

function Legend({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className="flex items-center gap-1.5"><span className={cn('inline-block size-3 rounded-sm', className)} />{children}</span>;
}
