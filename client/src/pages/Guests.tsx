import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Card, Input, PageHeader, Spinner, ErrorState, Table, Th, Td, Pagination, EmptyState, Button } from '@/components/ui';
import { useBase } from '@/auth/AuthContext';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/dates';
import type { Guest, Paged } from '@/lib/types';

export default function GuestsPage() {
  const base = useBase();
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get('q') ?? '');
  const query = params.get('q') ?? '';
  const page = Number(params.get('page') || 1);
  const q = useQuery({
    queryKey: ['guests', query, page],
    queryFn: () => api.get<Paged & { guests: Guest[] }>('/guests', { q: query, page, limit: 25 }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Guest records" subtitle="Everyone who has stayed or is booked, with their reservation history." />
      <Card className="mb-4 p-4">
        <form onSubmit={(e) => { e.preventDefault(); setParams(input.trim() ? { q: input.trim() } : {}); }} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-600/60" />
            <Input className="pl-9" placeholder="Search by name, phone or email" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Search guests" />
          </div>
          <Button type="submit">Search</Button>
        </form>
      </Card>
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data!.guests.length === 0 ? (
          <EmptyState title={query ? 'No guests match your search' : 'No guest records yet'}>Guests are added automatically when a reservation is created.</EmptyState>
        ) : (
          <>
            <Table>
              <thead><tr><Th>Name</Th><Th>Phone</Th><Th>Email</Th><Th className="text-right">Reservations</Th><Th>Latest check-in</Th></tr></thead>
              <tbody>
                {q.data!.guests.map((g) => (
                  <tr key={g.id} className="hover:bg-ink-50/40">
                    <Td><Link to={`${base}/guests/${g.id}`} className="font-medium text-ink-900 hover:text-gold-700 hover:underline">{g.fullName}</Link></Td>
                    <Td>{g.phone}</Td>
                    <Td className="text-ink-700">{g.email ?? '—'}</Td>
                    <Td className="text-right tabular-nums">{g.reservationCount}</Td>
                    <Td>{fmtDate(g.lastCheckIn)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={q.data!.page} pages={q.data!.pages} total={q.data!.total} onPage={(p) => setParams({ ...(query ? { q: query } : {}), page: String(p) })} />
          </>
        )}
      </Card>
    </>
  );
}
