import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { LogIn, LogOut } from 'lucide-react';
import { Button, Card, CardHeader, EmptyState, StatusBadge } from '@/components/ui';
import { useBase } from '@/auth/AuthContext';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, nightsLabel } from '@/lib/dates';
import type { Reservation, ReservationStatus } from '@/lib/types';

function useStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReservationStatus }) => api.post<{ reservation: Reservation }>(`/reservations/${id}/status`, { status }),
    onSuccess: ({ reservation: r }) => {
      toast.success(`${r.guest.fullName} — ${r.status} (${r.room.name})`);
      qc.invalidateQueries();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export function GuestList({ title, rows, empty, kind, subtitle }: {
  title: string; rows: Reservation[]; empty: string; kind: 'arrival' | 'departure' | 'list'; subtitle?: string;
}) {
  const base = useBase();
  const m = useStatus();
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} action={<span className="rounded-full bg-ink-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-ink-700">{rows.length}</span>} />
      {rows.length === 0 ? <EmptyState title={empty} /> : (
        <ul className="divide-y divide-ink-100">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <Link to={`${base}/reservations/${r.id}`} className="min-w-0 flex-1 group">
                <p className="truncate font-medium text-ink-900 group-hover:text-gold-700">{r.guest.fullName}</p>
                <p className="text-xs text-ink-600">
                  {r.room.name} · {fmtDate(r.checkIn, { day: 'numeric', month: 'short' })} → {fmtDate(r.checkOut, { day: 'numeric', month: 'short' })} · {nightsLabel(r.nights)}
                </p>
              </Link>
              <div className="flex items-center gap-2">
                <StatusBadge status={r.status} />
                {kind === 'arrival' && r.status === 'Reserved' && (
                  <Button size="sm" variant="gold" loading={m.isPending && m.variables?.id === r.id} onClick={() => m.mutate({ id: r.id, status: 'Checked In' })}>
                    <LogIn className="size-3.5" /> Check in
                  </Button>
                )}
                {kind === 'departure' && r.status === 'Checked In' && (
                  <Button size="sm" variant="primary" loading={m.isPending && m.variables?.id === r.id} onClick={() => m.mutate({ id: r.id, status: 'Checked Out' })}>
                    <LogOut className="size-3.5" /> Check out
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
