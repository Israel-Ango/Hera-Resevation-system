import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader, Spinner, ErrorState, Alert } from '@/components/ui';
import { ReservationForm } from '@/components/ReservationForm';
import { useBase, useIsAdmin } from '@/auth/AuthContext';
import { api } from '@/lib/api';
import type { Reservation } from '@/lib/types';

export default function EditReservationPage() {
  const { id } = useParams();
  const base = useBase();
  const admin = useIsAdmin();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['reservation', id], queryFn: () => api.get<{ reservation: Reservation }>(`/reservations/${id}`).then((r) => r.reservation) });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data!;
  if (!admin && ['Cancelled', 'Checked Out'].includes(r.status)) {
    return <Alert>{r.status} reservations can only be edited by an administrator.</Alert>;
  }

  return (
    <>
      <PageHeader title={`Edit ${r.reference}`} subtitle="Changes update this reservation in place." />
      <ReservationForm
        existing={r}
        submitLabel="Save changes"
        initial={{
          guestName: r.guest.fullName,
          phone: r.guest.phone,
          email: r.guest.email ?? '',
          roomId: r.room.id,
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          numberOfGuests: r.numberOfGuests ?? '',
          notes: r.notes,
        }}
        onSubmit={async (v) => {
          await api.patch(`/reservations/${r.id}`, {
            guestId: v.guestId,
            guestName: v.guestName,
            phone: v.phone,
            email: v.email || null,
            roomId: v.roomId,
            checkIn: v.checkIn,
            checkOut: v.checkOut,
            numberOfGuests: v.numberOfGuests === '' ? null : v.numberOfGuests,
            notes: v.notes,
          });
          qc.invalidateQueries();
          toast.success(`Reservation ${r.reference} updated`);
          navigate(`${base}/reservations/${r.id}`);
        }}
      />
    </>
  );
}
