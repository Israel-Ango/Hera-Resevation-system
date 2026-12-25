import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui';
import { ReservationForm } from '@/components/ReservationForm';
import { useBase } from '@/auth/AuthContext';
import { api } from '@/lib/api';
import { nightsLabel, fmtDate } from '@/lib/dates';
import type { Reservation } from '@/lib/types';

export default function NewReservationPage() {
  const base = useBase();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const initial = {
    ...(params.get('roomId') ? { roomId: params.get('roomId')! } : {}),
    ...(params.get('checkIn') ? { checkIn: params.get('checkIn')! } : {}),
    ...(params.get('checkOut') ? { checkOut: params.get('checkOut')! } : {}),
  };

  return (
    <>
      <PageHeader title="New reservation" subtitle="Record a guest booking. Availability is confirmed when you save." />
      <ReservationForm
        initial={initial}
        submitLabel="Save reservation"
        onSubmit={async (v) => {
          const { reservation: r } = await api.post<{ reservation: Reservation }>('/reservations', {
            guestId: v.guestId,
            guestName: v.guestName,
            phone: v.phone,
            email: v.email || null,
            roomId: v.roomId,
            checkIn: v.checkIn,
            checkOut: v.checkOut,
            numberOfGuests: v.numberOfGuests === '' ? null : v.numberOfGuests,
            notes: v.notes,
            status: v.status,
          });
          qc.invalidateQueries();
          toast.success(`Reservation ${r.reference} saved`, {
            description: `${r.guest.fullName} · ${r.room.name} · ${fmtDate(r.checkIn)} → ${fmtDate(r.checkOut)} (${nightsLabel(r.nights)})`,
            duration: 6000,
          });
          navigate(`${base}/reservations/${r.id}`);
        }}
      />
    </>
  );
}
