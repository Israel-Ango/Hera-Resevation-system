import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search, DoorOpen, CalendarCheck, LogIn, LogOut } from 'lucide-react';
import { Button, Card, CardHeader, Input, PageHeader, Spinner, ErrorState, StatCard, Alert } from '@/components/ui';
import { GuestList } from '@/components/TodayLists';
import { AvailabilityChecker } from '@/components/AvailabilityChecker';
import { ReservationTable } from '@/components/ReservationTable';
import { useAuth } from '@/auth/AuthContext';
import { fmtDate } from '@/lib/dates';
import { useSummary } from './AdminDashboard';

export default function ReceptionDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const summary = useSummary();
  if (summary.isLoading) return <Spinner />;
  if (summary.error) return <ErrorState error={summary.error} onRetry={() => summary.refetch()} />;
  const s = summary.data!;
  const current = [...s.inHouse, ...s.upcoming];

  return (
    <>
      <PageHeader
        title={`Welcome, ${user?.name ?? ''}`}
        subtitle={fmtDate(s.today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        actions={<Link to="/reception/reservations/new"><Button variant="gold" size="lg"><Plus className="size-4" /> New reservation</Button></Link>}
      />
      <Card className="mb-6 p-4">
        <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) navigate(`/reception/reservations?q=${encodeURIComponent(q.trim())}`); }} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-600/60" />
            <Input className="pl-9" placeholder="Find a reservation by guest name, phone, reference or room" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search reservations" />
          </div>
          <Button type="submit">Search</Button>
        </form>
      </Card>
      {s.overdueDepartures.length > 0 && (
        <div className="mb-4"><Alert tone="warning">Still checked in past check-out: {s.overdueDepartures.map((r) => `${r.guest.fullName} (${r.room.name}, due ${fmtDate(r.checkOut)})`).join(', ')}.</Alert></div>
      )}
      <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Arrivals today" value={s.arrivalsToday.length} icon={<LogIn className="size-5" />} tone="gold" />
        <StatCard label="Departures today" value={s.departuresToday.length} icon={<LogOut className="size-5" />} />
        <StatCard label="In house" value={s.occupiedNow} icon={<DoorOpen className="size-5" />} hint={`of ${s.totalUnits} units`} />
        <StatCard label="Free tonight" value={s.availableTonight} icon={<CalendarCheck className="size-5" />} tone="green" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <GuestList title="Today's arrivals" rows={s.arrivalsToday} empty="No arrivals today" kind="arrival" />
        <GuestList title="Today's departures" rows={s.departuresToday} empty="No departures today" kind="departure" />
      </div>
      <div className="mt-6"><AvailabilityChecker title="Room availability" /></div>
      <div className="mt-6">
        <GuestList title="Current & upcoming reservations" rows={current} empty="No current or upcoming reservations" kind="departure" subtitle="Guests in house, then the next arrivals" />
      </div>
      <Card className="mt-6">
        <CardHeader title="Recent reservation records" action={<Link to="/reception/reservations" className="text-xs font-medium text-gold-700 hover:underline">All reservations</Link>} />
        <ReservationTable rows={s.recent} compact />
      </Card>
    </>
  );
}
