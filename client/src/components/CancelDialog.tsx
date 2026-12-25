import { useState, useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ConfirmDialog, Field, Textarea, Alert } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/dates';
import type { Reservation } from '@/lib/types';

export function CancelDialog({ reservation, onClose }: { reservation: Reservation | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  useEffect(() => setReason(''), [reservation?.id]);
  const m = useMutation({
    mutationFn: (r: Reservation) => api.post<{ reservation: Reservation }>(`/reservations/${r.id}/cancel`, { reason: reason.trim() || undefined }),
    onSuccess: ({ reservation: r }) => {
      toast.success(`Reservation ${r.reference} cancelled. ${r.room.name} is available again for those dates.`);
      qc.invalidateQueries();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open={!!reservation}
      onClose={() => { m.reset(); onClose(); }}
      onConfirm={() => reservation && m.mutate(reservation)}
      title="Cancel reservation?"
      confirmLabel="Cancel reservation"
      tone="danger"
      loading={m.isPending}
    >
      {reservation && (
        <div className="space-y-4">
          <p>
            <strong>{reservation.reference}</strong> — {reservation.guest.fullName}, {reservation.room.name},{' '}
            {fmtDate(reservation.checkIn)} → {fmtDate(reservation.checkOut)}.
          </p>
          <p className="text-ink-600">The record is kept for history and the room is released for these dates.</p>
          <Field label="Reason (optional)" htmlFor="cancel-reason">
            <Textarea id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className="min-h-16" />
          </Field>
          {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        </div>
      )}
    </ConfirmDialog>
  );
}
