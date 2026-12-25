import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, LogIn, LogOut, XCircle, RotateCcw, ArrowLeft, History } from 'lucide-react';
import { Button, Card, CardHeader, PageHeader, Spinner, ErrorState, StatusBadge, ConfirmDialog, Alert, Field, Textarea } from '@/components/ui';
import { CancelDialog } from '@/components/CancelDialog';
import { useBase, useIsAdmin } from '@/auth/AuthContext';
import { useHotelToday } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime, nightsLabel } from '@/lib/dates';
import type { Reservation, ReservationStatus } from '@/lib/types';

export default function ReservationDetailPage() {
  const { id } = useParams();
  const base = useBase();
  const admin = useIsAdmin();
  const today = useHotelToday();
  const qc = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [pending, setPending] = useState<{ status: ReservationStatus; label: string } | null>(null);
  const [note, setNote] = useState('');

  const q = useQuery({ queryKey: ['reservation', id], queryFn: () => api.get<{ reservation: Reservation }>(`/reservations/${id}`).then((r) => r.reservation) });
  const m = useMutation({
    mutationFn: (status: ReservationStatus) => api.post<{ reservation: Reservation }>(`/reservations/${id}/status`, { status, note: note.trim() || undefined }),
    onSuccess: ({ reservation }) => {
      toast.success(`${reservation.reference} is now ${reservation.status}.`);
      qc.invalidateQueries();
      setPending(null);
      setNote('');
    },
  });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data!;
  const canEdit = admin || !['Cancelled', 'Checked Out'].includes(r.status);
  const canCheckIn = r.status === 'Reserved' && today >= r.checkIn && (today < r.checkOut || admin);

  const actions: { status: ReservationStatus; label: string; icon: typeof LogIn; variant: 'gold' | 'primary' | 'outline' }[] = [];
  if (r.status === 'Reserved') actions.push({ status: 'Checked In', label: 'Check in guest', icon: LogIn, variant: 'gold' });
  if (r.status === 'Checked In') actions.push({ status: 'Checked Out', label: 'Check out guest', icon: LogOut, variant: 'gold' });
  if (admin && r.status === 'Checked In') actions.push({ status: 'Reserved', label: 'Undo check-in', icon: RotateCcw, variant: 'outline' });
  if (admin && r.status === 'Checked Out') actions.push({ status: 'Checked In', label: 'Undo check-out', icon: RotateCcw, variant: 'outline' });
  if (admin && r.status === 'Cancelled') actions.push({ status: 'Reserved', label: 'Reinstate reservation', icon: RotateCcw, variant: 'outline' });

  return (
    <>
      <Link to={`${base}/reservations`} className="mb-3 inline-flex items-center gap-1 text-sm text-ink-600 hover:text-ink-900"><ArrowLeft className="size-4" /> All reservations</Link>
      <PageHeader
        title={r.guest.fullName}
        subtitle={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{r.reference}</span> <StatusBadge status={r.status} /></span>}
        actions={
          <>
            {actions.map((a) => (
              <Button key={a.label} variant={a.variant} onClick={() => setPending(a)} disabled={a.status === 'Checked In' && r.status === 'Reserved' && !canCheckIn} title={a.status === 'Checked In' && !canCheckIn ? `Check-in opens on ${fmtDate(r.checkIn)}` : undefined}>
                <a.icon className="size-4" /> {a.label}
              </Button>
            ))}
            {canEdit && <Link to={`${base}/reservations/${r.id}/edit`}><Button variant="outline"><Pencil className="size-4" /> Edit</Button></Link>}
            {r.status === 'Reserved' && <Button variant="outline" className="text-red-700" onClick={() => setCancelOpen(true)}><XCircle className="size-4" /> Cancel</Button>}
          </>
        }
      />
      {r.status === 'Reserved' && today < r.checkIn && (
        <div className="mb-4"><Alert tone="info">Check-in becomes available on {fmtDate(r.checkIn)}.</Alert></div>
      )}
      {r.status === 'Checked In' && today > r.checkOut && (
        <div className="mb-4"><Alert tone="warning">This guest was due to check out on {fmtDate(r.checkOut)}. Check them out or extend the stay.</Alert></div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Reservation details" />
          <dl className="grid gap-x-6 gap-y-4 p-5 text-sm sm:grid-cols-2">
            <Item label="Room or suite">{r.room.name}</Item>
            <Item label="Category">{r.room.category}</Item>
            <Item label="Check-in">{fmtDate(r.checkIn, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Item>
            <Item label="Check-out">{fmtDate(r.checkOut, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</Item>
            <Item label="Length of stay">{nightsLabel(r.nights)}</Item>
            <Item label="Number of guests">{r.numberOfGuests ?? '—'}</Item>
            <Item label="Special requests or notes" wide>{r.notes ? <span className="whitespace-pre-wrap">{r.notes}</span> : '—'}</Item>
            {r.cancellationReason && <Item label="Cancellation reason" wide>{r.cancellationReason}</Item>}
          </dl>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Guest" action={<Link to={`${base}/guests/${r.guest.id}`} className="text-xs font-medium text-gold-700 hover:underline">View history</Link>} />
            <dl className="space-y-3 p-5 text-sm">
              <Item label="Name">{r.guest.fullName}</Item>
              <Item label="Phone"><a href={`tel:${r.guest.phone}`} className="hover:underline">{r.guest.phone}</a></Item>
              <Item label="Email">{r.guest.email ?? '—'}</Item>
            </dl>
          </Card>
          <Card>
            <CardHeader title="Record" />
            <dl className="space-y-3 p-5 text-sm">
              <Item label="Created by">{r.createdBy?.name} · {fmtDateTime(r.createdAt)}</Item>
              <Item label="Last updated by">{r.updatedBy?.name} · {fmtDateTime(r.updatedAt)}</Item>
            </dl>
          </Card>
        </div>
        <Card className="lg:col-span-3">
          <CardHeader title={<span className="flex items-center gap-2"><History className="size-4 text-gold-600" /> Status history</span>} />
          <ol className="divide-y divide-ink-100">
            {[...r.statusHistory].reverse().map((h, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                <span className="flex items-center gap-3"><StatusBadge status={h.status} />{h.note && <span className="text-ink-600">“{h.note}”</span>}</span>
                <span className="text-ink-600">{h.changedBy?.name ?? 'Unknown'} · {fmtDateTime(h.changedAt)}</span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      <CancelDialog reservation={cancelOpen ? r : null} onClose={() => setCancelOpen(false)} />
      <ConfirmDialog
        open={!!pending}
        onClose={() => { setPending(null); m.reset(); }}
        onConfirm={() => pending && m.mutate(pending.status)}
        title={pending?.label ?? ''}
        confirmLabel={pending?.label}
        loading={m.isPending}
      >
        <div className="space-y-4">
          <p>Change <strong>{r.reference}</strong> ({r.guest.fullName}, {r.room.name}) from <strong>{r.status}</strong> to <strong>{pending?.status}</strong>?</p>
          <Field label="Note (optional)" htmlFor="status-note"><Textarea id="status-note" className="min-h-16" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
          {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        </div>
      </ConfirmDialog>
    </>
  );
}

function Item({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <dt className="text-xs font-medium uppercase tracking-wide text-ink-600/70">{label}</dt>
      <dd className="mt-0.5 text-ink-900">{children}</dd>
    </div>
  );
}
