import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Card, PageHeader, Spinner, ErrorState, Table, Th, Td, Pagination, Field, Input, Select, Badge, EmptyState } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/dates';
import type { AuditLogEntry, Paged } from '@/lib/types';

type Tone = 'red' | 'green' | 'gray' | 'ink';
const tone = (a: string): Tone =>
  a.includes('CANCEL') || a.includes('FAILED') || a.includes('DEACTIVATED') ? 'red' : a.includes('CREATED') ? 'green' : a.includes('LOGIN') ? 'gray' : 'ink';
const label = (a: string) => a.replace(/_/g, ' ').toLowerCase();

export default function ActivityLogsPage() {
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const logs = useQuery({
    queryKey: ['audit', search, action, from, to, page],
    queryFn: () => api.get<Paged & { logs: AuditLogEntry[]; actions: string[] }>('/audit-logs', { q: search, action, from, to, page, limit: 50 }),
    placeholderData: keepPreviousData,
  });
  const apply = () => {
    setSearch(q.trim());
    setPage(1);
  };

  return (
    <>
      <PageHeader title="Activity logs" subtitle="A permanent record of sign-ins, reservation changes and administrative actions." />
      <Card className="mb-4 p-4">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" onSubmit={(e) => { e.preventDefault(); apply(); }}>
          <Field label="Search" htmlFor="al-q" className="lg:col-span-2">
            <Input id="al-q" placeholder="Reference, staff or description" value={q} onChange={(e) => setQ(e.target.value)} onBlur={apply} />
          </Field>
          <Field label="Action" htmlFor="al-a">
            <Select id="al-a" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
              <option value="">All actions</option>
              {logs.data?.actions.map((a) => <option key={a} value={a}>{label(a)}</option>)}
            </Select>
          </Field>
          <Field label="From" htmlFor="al-f"><Input id="al-f" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></Field>
          <Field label="To" htmlFor="al-t"><Input id="al-t" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></Field>
        </form>
      </Card>
      <Card>
        {logs.isLoading ? <Spinner /> : logs.error ? <ErrorState error={logs.error} onRetry={() => logs.refetch()} /> : logs.data!.logs.length === 0 ? (
          <EmptyState title="No activity matches these filters" />
        ) : (
          <>
            <Table>
              <thead><tr><Th>When</Th><Th>Staff</Th><Th>Action</Th><Th>Details</Th></tr></thead>
              <tbody>
                {logs.data!.logs.map((l) => (
                  <tr key={l.id} className="align-top">
                    <Td className="whitespace-nowrap text-xs text-ink-600">{fmtDateTime(l.createdAt)}</Td>
                    <Td className="whitespace-nowrap">
                      {l.username ? (
                        <>
                          <span className="font-medium">{l.username}</span>
                          <span className="block text-xs text-ink-600">{l.role}</span>
                        </>
                      ) : <span className="text-ink-600">System</span>}
                    </Td>
                    <Td><Badge tone={tone(l.action)}>{label(l.action)}</Badge></Td>
                    <Td className="min-w-72 max-w-xl whitespace-normal">
                      {l.entityType === 'Reservation' && l.entityId ? (
                        <Link to={`/admin/reservations/${l.entityId}`} className="hover:text-gold-700 hover:underline">{l.summary}</Link>
                      ) : l.summary}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={logs.data!.page} pages={logs.data!.pages} total={logs.data!.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
