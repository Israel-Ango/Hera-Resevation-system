import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BedDouble, DoorOpen, CalendarCheck, LogIn, LogOut, CalendarClock, ClipboardCheck, Ban, Plus } from 'lucide-react';
import { Button, Card, CardHeader, PageHeader, Spinner, ErrorState, StatCard, Alert } from '@/components/ui';
import { GuestList } from '@/components/TodayLists';
import { AvailabilityChecker } from '@/components/AvailabilityChecker';
import { ReservationTable } from '@/components/ReservationTable';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/dates';
import type { DashboardSummary } from '@/lib/types';

export function useSummary() {
  return useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<DashboardSummary>('/dashboard/summary'), refetchInterval: 60_000 });
}

export default function AdminDashboard() {
  const q = useSummary();
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data!;
  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={fmtDate(s.today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        actions={<Link to="/admin/reservations/new"><Button variant="gold"><Plus className="size-4" /> New reservation</Button></Link>}
      />
      {s.overdueDepartures.length > 0 && (
        <div className="mb-4"><Alert tone="warning">{s.overdueDepartures.length} guest(s) are still checked in past their check-out date: {s.overdueDepartures.map((r) => `${r.guest.fullName} (${r.room.name})`).join(', ')}.</Alert></div>
      )}
      <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Accommodation units" value={s.totalUnits} icon={<BedDouble className="size-5" />} hint="Active rooms & suites" />
        <StatCard label="Occupied now" value={s.occupiedNow} icon={<DoorOpen className="size-5" />} tone="gold" hint="Guests checked in" />
        <StatCard label="Available tonight" value={s.availableTonight} icon={<CalendarCheck className="size-5" />} tone="green" hint={`${s.bookedTonight} booked tonight`} />
        <StatCard label="Upcoming reservations" value={s.counts.upcoming} icon={<CalendarClock className="size-5" />} hint="Arriving after today" />
        <StatCard label="Today's check-ins" value={s.arrivalsToday.length} icon={<LogIn className="size-5" />} hint={`${s.arrivalsToday.filter((r) => r.status === 'Checked In').length} arrived`} />
        <StatCard label="Today's check-outs" value={s.departuresToday.length} icon={<LogOut className="size-5" />} hint={`${s.departuresToday.filter((r) => r.status === 'Checked Out').length} departed`} />
        <StatCard label="Active reservations" value={s.counts.active} icon={<ClipboardCheck className="size-5" />} tone="green" hint={`${s.counts.reserved} reserved · ${s.counts.checkedIn} in house`} />
        <StatCard label="Cancelled" value={s.counts.cancelled} icon={<Ban className="size-5" />} tone="red" hint={`${s.counts.total} reservations in total`} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <GuestList title="Today's check-ins" rows={s.arrivalsToday} empty="No arrivals today" kind="arrival" />
        <GuestList title="Today's check-outs" rows={s.departuresToday} empty="No departures today" kind="departure" />
      </div>
      <div className="mt-6"><AvailabilityChecker /></div>
      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <GuestList title="Upcoming reservations" rows={s.upcoming} empty="No upcoming reservations" kind="list" subtitle="Next 10 arrivals" />
        <GuestList title="In house" rows={s.inHouse} empty="No guests checked in" kind="departure" />
      </div>
      <Card className="mt-6">
        <CardHeader title="Recently recorded" action={<Link to="/admin/reservations" className="text-xs font-medium text-gold-700 hover:underline">All reservations</Link>} />
        <ReservationTable rows={s.recent} compact />
      </Card>
    </>
  );
}
