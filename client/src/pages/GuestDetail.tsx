import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { Button, Card, CardHeader, PageHeader, Spinner, ErrorState, Modal, Field, Input, Alert } from '@/components/ui';
import { ReservationTable } from '@/components/ReservationTable';
import { useBase } from '@/auth/AuthContext';
import { useHotelToday } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import type { Guest, Reservation } from '@/lib/types';

const schema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  phone: z.string().trim().min(5, 'Phone number is required').regex(/^\+?[\d\s\-()]{5,}$/, 'Enter a valid phone number'),
  email: z.union([z.string().trim().email('Enter a valid email address'), z.literal('')]),
});
type Form = z.infer<typeof schema>;

export default function GuestDetailPage() {
  const { id } = useParams();
  const base = useBase();
  const today = useHotelToday();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['guest', id], queryFn: () => api.get<{ guest: Guest; reservations: Reservation[] }>(`/guests/${id}`) });
  const form = useForm<Form>({ resolver: zodResolver(schema) });
  const m = useMutation({
    mutationFn: (v: Form) => api.patch(`/guests/${id}`, { ...v, email: v.email || null }),
    onSuccess: () => { toast.success('Guest record updated.'); qc.invalidateQueries(); setEditing(false); },
  });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { guest, reservations } = q.data!;
  const upcoming = reservations.filter((r) => r.checkOut >= today && r.status !== 'Cancelled' && r.status !== 'Checked Out').sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const past = reservations.filter((r) => !upcoming.includes(r));
  const nights = reservations.filter((r) => r.status === 'Checked Out' || r.status === 'Checked In').reduce((a, r) => a + r.nights, 0);

  return (
    <>
      <Link to={`${base}/guests`} className="mb-3 inline-flex items-center gap-1 text-sm text-ink-600 hover:text-ink-900"><ArrowLeft className="size-4" /> All guests</Link>
      <PageHeader
        title={guest.fullName}
        subtitle={[guest.phone, guest.email].filter(Boolean).join(' · ')}
        actions={
          <>
            <Button variant="outline" onClick={() => { form.reset({ fullName: guest.fullName, phone: guest.phone, email: guest.email ?? '' }); setEditing(true); }}><Pencil className="size-4" /> Edit guest</Button>
            <Link to={`${base}/reservations/new`}><Button variant="gold"><Plus className="size-4" /> New reservation</Button></Link>
          </>
        }
      />
      <div className="mb-6 grid grid-cols-3 gap-3">
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-600/80">Reservations</p><p className="text-2xl font-semibold">{reservations.length}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-600/80">Nights stayed</p><p className="text-2xl font-semibold">{nights}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-600/80">Upcoming</p><p className="text-2xl font-semibold">{upcoming.length}</p></Card>
      </div>
      <Card className="mb-6"><CardHeader title="Current & upcoming reservations" /><ReservationTable rows={upcoming} compact empty="No upcoming reservations" /></Card>
      <Card><CardHeader title="Previous reservations" subtitle="Completed and cancelled stays" /><ReservationTable rows={past} compact empty="No previous reservations" /></Card>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit guest record" footer={
        <><Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button><Button onClick={form.handleSubmit((v) => m.mutate(v))} loading={m.isPending}>Save</Button></>
      }>
        <form className="space-y-4" onSubmit={form.handleSubmit((v) => m.mutate(v))} noValidate>
          {m.error && <Alert>{errorMessage(m.error)}</Alert>}
          <Field label="Full name" htmlFor="g-name" required error={form.formState.errors.fullName?.message}><Input id="g-name" {...form.register('fullName')} /></Field>
          <Field label="Phone number" htmlFor="g-phone" required error={form.formState.errors.phone?.message}><Input id="g-phone" type="tel" {...form.register('phone')} /></Field>
          <Field label="Email" htmlFor="g-email" error={form.formState.errors.email?.message}><Input id="g-email" type="email" {...form.register('email')} /></Field>
          <p className="text-xs text-ink-600">Changes apply to every reservation linked to this guest.</p>
        </form>
      </Modal>
    </>
  );
}
