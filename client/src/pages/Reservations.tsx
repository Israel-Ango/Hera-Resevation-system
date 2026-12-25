import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Plus, Search, RotateCcw } from 'lucide-react';
import { Button, Card, Input, Select, PageHeader, Spinner, ErrorState, Pagination, Field } from '@/components/ui';
import { ReservationTable } from '@/components/ReservationTable';
import { CancelDialog } from '@/components/CancelDialog';
import { useBase } from '@/auth/AuthContext';
import { useRooms } from '@/lib/hooks';
import { api } from '@/lib/api';
import { STATUSES, ROOM_CATEGORIES, type Reservation, type Paged } from '@/lib/types';

export default function ReservationsPage() {
  const base = useBase();
  const rooms = useRooms();
  const [params, setParams] = useSearchParams();
  const [qInput, setQInput] = useState(params.get('q') ?? '');
  const [cancelling, setCancelling] = useState<Reservation | null>(null);

  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    category: params.get('category') ?? '',
    roomId: params.get('roomId') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    sort: params.get('sort') ?? '-createdAt',
    page: Number(params.get('page') || 1),
  };
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const q = useQuery({
    queryKey: ['reservations', filters],
    queryFn: () => api.get<Paged & { reservations: Reservation[] }>('/reservations', { ...filters, limit: 25 }),
    placeholderData: keepPreviousData,
  });

  const hasFilters = Object.entries(filters).some(([k, v]) => !['page', 'sort'].includes(k) && v);

  return (
    <>
      <PageHeader
        title="Reservations"
        subtitle="Search, filter and manage every guest reservation."
        actions={<Link to={`${base}/reservations/new`}><Button variant="gold"><Plus className="size-4" /> New reservation</Button></Link>}
      />
      <Card className="mb-4 p-4">
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => { e.preventDefault(); set('q', qInput.trim()); }}
        >
          <Field label="Search" htmlFor="q" className="sm:col-span-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-600/60" />
              <Input id="q" className="pl-9" placeholder="Guest, phone, reference or room" value={qInput} onChange={(e) => setQInput(e.target.value)} onBlur={() => set('q', qInput.trim())} />
            </div>
          </Field>
          <Field label="Status" htmlFor="status">
            <Select id="status" value={filters.status} onChange={(e) => set('status', e.target.value)}>
              <option value="">All statuses</option>
              <option value="Reserved,Checked In">Active (Reserved + Checked In)</option>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </Select>
          </Field>
          <Field label="Category" htmlFor="category">
            <Select id="category" value={filters.category} onChange={(e) => set('category', e.target.value)}>
              <option value="">All categories</option>
              {ROOM_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Room" htmlFor="roomId">
            <Select id="roomId" value={filters.roomId} onChange={(e) => set('roomId', e.target.value)}>
              <option value="">All rooms</option>
              {rooms.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
          <Field label="Sort" htmlFor="sort">
            <Select id="sort" value={filters.sort} onChange={(e) => set('sort', e.target.value)}>
              <option value="-createdAt">Newest first</option>
              <option value="checkIn">Check-in (soonest)</option>
              <option value="-checkIn">Check-in (latest)</option>
            </Select>
          </Field>
          <Field label="Staying from" htmlFor="from">
            <Input id="from" type="date" value={filters.from} onChange={(e) => set('from', e.target.value)} />
          </Field>
          <Field label="Staying until" htmlFor="to">
            <Input id="to" type="date" value={filters.to} onChange={(e) => set('to', e.target.value)} />
          </Field>
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
            <Button type="submit" variant="primary">Search</Button>
            {hasFilters && (
              <Button variant="ghost" onClick={() => { setQInput(''); setParams({}, { replace: true }); }}>
                <RotateCcw className="size-4" /> Clear filters
              </Button>
            )}
          </div>
        </form>
      </Card>
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
          <>
            <ReservationTable rows={q.data!.reservations} onCancel={setCancelling} empty={hasFilters ? 'No reservations match these filters' : 'No reservations yet'} />
            <Pagination page={q.data!.page} pages={q.data!.pages} total={q.data!.total} onPage={(p) => set('page', String(p))} />
          </>
        )}
      </Card>
      <CancelDialog reservation={cancelling} onClose={() => setCancelling(null)} />
    </>
  );
}
