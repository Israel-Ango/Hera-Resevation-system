import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Card, CardHeader, PageHeader, Spinner, ErrorState, Field, Input, StatCard, Table, Th, Td, Button } from '@/components/ui';
import { useHotelToday } from '@/lib/hooks';
import { api } from '@/lib/api';
import { addDays, fmtDate, isValidDate } from '@/lib/dates';

interface Report {
  from: string;
  to: string;
  nights: number;
  totalRooms: number;
  occupiedRoomNights: number;
  availableRoomNights: number;
  occupancyRate: number;
  reservationsStartingInPeriod: number;
  statusCounts: Record<string, number>;
  cancellationRate: number;
  averageLengthOfStay: number;
  rooms: { id: string; name: string; category: string; occupiedNights: number; occupancyRate: number }[];
  categories: { category: string; rooms: number; occupiedNights: number; availableNights: number; occupancyRate: number }[];
  daily: { date: string; occupied: number }[];
}

interface MonthRow {
  month: string; // YYYY-MM
  nights: number;
  occupiedRoomNights: number;
  availableRoomNights: number;
  occupancyRate: number;
  reservations: number;
  cancelled: number;
  cancellationRate: number;
  guests: number;
  averageLengthOfStay: number;
}
interface MonthlyReport {
  year: number;
  totalRooms: number;
  months: MonthRow[];
  totals: Omit<MonthRow, 'month' | 'nights'>;
  busiestMonth: string | null;
}

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const monthStart = (d: string) => `${d.slice(0, 8)}01`;
const monthEnd = (d: string) => addDays(monthStart(addDays(monthStart(d), 32)), -1);

export default function ReportsPage() {
  const today = useHotelToday();
  const [from, setFrom] = useState(monthStart(today));
  const [to, setTo] = useState(monthEnd(today));
  const valid = isValidDate(from) && isValidDate(to) && to >= from;
  const q = useQuery({
    queryKey: ['report', from, to],
    queryFn: () => api.get<Report>('/reports/occupancy', { from, to }),
    enabled: valid,
  });
  const preset = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
  };

  return (
    <>
      <PageHeader title="Reports" subtitle="Occupancy and reservation summaries. Cancelled reservations are excluded from occupancy." />
      <Card className="mb-6 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From (first night)" htmlFor="rp-from"><Input id="rp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To (last night)" htmlFor="rp-to" error={!valid ? 'Must be on or after "From"' : undefined}><Input id="rp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Button variant="outline" size="sm" onClick={() => preset(monthStart(today), monthEnd(today))}>This month</Button>
          <Button variant="outline" size="sm" onClick={() => preset(addDays(today, -6), today)}>Last 7 nights</Button>
          <Button variant="outline" size="sm" onClick={() => preset(today, addDays(today, 6))}>Next 7 nights</Button>
          <Button variant="outline" size="sm" onClick={() => preset(addDays(today, -29), today)}>Last 30 nights</Button>
        </div>
      </Card>
      {!valid ? null : q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <ReportBody r={q.data!} />}
      <MonthlyBreakdown
        today={today}
        onPickMonth={(m) => {
          preset(`${m}-01`, monthEnd(`${m}-01`));
          window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        }}
      />
    </>
  );
}

function ReportBody({ r }: { r: Report }) {
  const max = Math.max(r.totalRooms, 1);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Occupancy" value={pct(r.occupancyRate)} hint={`${r.occupiedRoomNights} of ${r.availableRoomNights} room-nights`} tone="gold" />
        <StatCard label="Reservations starting" value={r.reservationsStartingInPeriod} hint={`${r.nights}-night period`} />
        <StatCard label="Average stay" value={`${r.averageLengthOfStay} nights`} hint="Excluding cancellations" tone="green" />
        <StatCard label="Cancellation rate" value={pct(r.cancellationRate)} hint={`${r.statusCounts.Cancelled ?? 0} cancelled`} tone="red" />
      </div>

      <Card className="mt-6">
        <CardHeader title="Rooms occupied per night" subtitle={`${fmtDate(r.from)} – ${fmtDate(r.to)} · out of ${r.totalRooms} units`} />
        <div className="overflow-x-auto p-5">
          <div className="flex h-44 items-end gap-1" style={{ minWidth: r.daily.length * 18 }}>
            {r.daily.map((d) => (
              <div key={d.date} className="group flex h-full flex-1 flex-col items-center justify-end" title={`${fmtDate(d.date)}: ${d.occupied} of ${r.totalRooms} rooms`}>
                <span className="mb-1 text-[10px] tabular-nums text-ink-600 opacity-0 group-hover:opacity-100">{d.occupied}</span>
                <div className="w-full rounded-t bg-ink-700 transition-colors group-hover:bg-gold-500" style={{ height: `${(d.occupied / max) * 100}%`, minHeight: d.occupied ? 2 : 0 }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-ink-600">
            <span>{fmtDate(r.from, { day: 'numeric', month: 'short' })}</span>
            <span>{fmtDate(r.to, { day: 'numeric', month: 'short' })}</span>
          </div>
        </div>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="By category" />
          <Table>
            <thead><tr><Th>Category</Th><Th className="text-right">Units</Th><Th className="text-right">Nights occupied</Th><Th className="text-right">Occupancy</Th></tr></thead>
            <tbody>
              {r.categories.map((c) => (
                <tr key={c.category}>
                  <Td>{c.category}</Td>
                  <Td className="text-right tabular-nums">{c.rooms}</Td>
                  <Td className="text-right tabular-nums">{c.occupiedNights} / {c.availableNights}</Td>
                  <Td className="text-right font-medium tabular-nums">{pct(c.occupancyRate)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
        <Card>
          <CardHeader title="Reservations by status" subtitle="Reservations whose check-in falls in the period" />
          <Table>
            <thead><tr><Th>Status</Th><Th className="text-right">Count</Th></tr></thead>
            <tbody>
              {Object.entries(r.statusCounts).map(([s, n]) => (
                <tr key={s}><Td>{s}</Td><Td className="text-right tabular-nums">{n}</Td></tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="By room" />
        <Table>
          <thead><tr><Th>Unit</Th><Th>Category</Th><Th className="text-right">Nights occupied</Th><Th className="w-1/3">Occupancy</Th></tr></thead>
          <tbody>
            {r.rooms.map((rm) => (
              <tr key={rm.id}>
                <Td className="font-medium">{rm.name}</Td>
                <Td>{rm.category}</Td>
                <Td className="text-right tabular-nums">{rm.occupiedNights} / {r.nights}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 rounded-full bg-ink-50"><div className="h-2 rounded-full bg-gold-500" style={{ width: pct(rm.occupancyRate) }} /></div>
                    <span className="w-12 text-right text-xs tabular-nums">{pct(rm.occupancyRate)}</span>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}

function MonthlyBreakdown({ today, onPickMonth }: { today: string; onPickMonth: (month: string) => void }) {
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = today.slice(0, 7);
  const [year, setYear] = useState(thisYear);
  const q = useQuery({
    queryKey: ['report-monthly', year],
    queryFn: () => api.get<MonthlyReport>('/reports/monthly', { year: String(year) }),
  });
  const monthName = (m: string) => fmtDate(`${m}-01`, { month: 'long' });

  return (
    <Card className="mt-6">
      <CardHeader
        title="Monthly breakdown"
        subtitle="Occupancy counts the nights in each month; bookings and cancellations count by check-in month. Click a month to see it in detail above."
        action={
          <div className="flex items-center gap-1">
            <Button variant="outline" size="sm" onClick={() => setYear(year - 1)} aria-label="Previous year"><ChevronLeft className="size-4" /></Button>
            <span className="w-14 text-center font-display text-lg tabular-nums text-ink-900">{year}</span>
            <Button variant="outline" size="sm" onClick={() => setYear(year + 1)} aria-label="Next year"><ChevronRight className="size-4" /></Button>
          </div>
        }
      />
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <MonthlyTable r={q.data!} thisMonth={thisMonth} monthName={monthName} onPickMonth={onPickMonth} />
      )}
    </Card>
  );
}

function MonthlyTable({ r, thisMonth, monthName, onPickMonth }: { r: MonthlyReport; thisMonth: string; monthName: (m: string) => string; onPickMonth: (m: string) => void }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 border-b border-ink-100 p-4 md:grid-cols-4">
        <StatCard label={`Occupancy ${r.year}`} value={pct(r.totals.occupancyRate)} hint={`${r.totals.occupiedRoomNights} of ${r.totals.availableRoomNights} room-nights`} tone="gold" />
        <StatCard label="Bookings" value={r.totals.reservations} hint={`${r.totals.guests} different guests`} />
        <StatCard label="Busiest month" value={r.busiestMonth ? monthName(r.busiestMonth) : '—'} hint={r.busiestMonth ? pct(r.months.find((m) => m.month === r.busiestMonth)!.occupancyRate) + ' occupancy' : 'No stays yet'} tone="green" />
        <StatCard label="Cancellations" value={r.totals.cancelled} hint={`${pct(r.totals.cancellationRate)} of bookings`} tone="red" />
      </div>
      <Table>
        <thead>
          <tr>
            <Th>Month</Th>
            <Th className="w-1/4">Occupancy</Th>
            <Th className="text-right">Room-nights</Th>
            <Th className="text-right">Bookings</Th>
            <Th className="text-right">Cancelled</Th>
            <Th className="text-right">Guests</Th>
            <Th className="text-right">Avg stay</Th>
          </tr>
        </thead>
        <tbody>
          {r.months.map((m) => {
            const current = m.month === thisMonth;
            const busiest = m.month === r.busiestMonth;
            return (
              <tr
                key={m.month}
                onClick={() => onPickMonth(m.month)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPickMonth(m.month))}
                tabIndex={0}
                role="button"
                aria-label={`Show ${monthName(m.month)} ${r.year} in detail`}
                className={`cursor-pointer transition-colors hover:bg-gold-100/50 focus-visible:bg-gold-100/50 focus-visible:outline-none ${current ? 'bg-ivory' : ''}`}
              >
                <Td className="font-medium">
                  {monthName(m.month)}
                  {current && <span className="ml-2 rounded-full bg-ink-50 px-2 py-0.5 text-[11px] font-normal text-ink-600">This month</span>}
                  {busiest && <span className="ml-2 rounded-full bg-gold-100 px-2 py-0.5 text-[11px] font-normal text-gold-700">Busiest</span>}
                </Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <div className="h-2 flex-1 rounded-full bg-ink-50"><div className="h-2 rounded-full bg-gold-500" style={{ width: pct(m.occupancyRate) }} /></div>
                    <span className="w-12 text-right text-xs tabular-nums">{pct(m.occupancyRate)}</span>
                  </div>
                </Td>
                <Td className="text-right tabular-nums text-ink-600">{m.occupiedRoomNights} / {m.availableRoomNights}</Td>
                <Td className="text-right tabular-nums">{m.reservations}</Td>
                <Td className="text-right tabular-nums">{m.cancelled}</Td>
                <Td className="text-right tabular-nums">{m.guests}</Td>
                <Td className="text-right tabular-nums">{m.averageLengthOfStay ? `${m.averageLengthOfStay} n` : '—'}</Td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-ink-100 font-semibold">
            <Td>Year total</Td>
            <Td className="tabular-nums">{pct(r.totals.occupancyRate)}</Td>
            <Td className="text-right tabular-nums">{r.totals.occupiedRoomNights} / {r.totals.availableRoomNights}</Td>
            <Td className="text-right tabular-nums">{r.totals.reservations}</Td>
            <Td className="text-right tabular-nums">{r.totals.cancelled}</Td>
            <Td className="text-right tabular-nums">{r.totals.guests}</Td>
            <Td className="text-right tabular-nums">{r.totals.averageLengthOfStay ? `${r.totals.averageLengthOfStay} n` : '—'}</Td>
          </tr>
        </tfoot>
      </Table>
    </>
  );
}
