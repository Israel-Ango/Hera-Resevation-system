import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, AlertTriangle, UserCheck, X, Search } from 'lucide-react';
import { Button, Input, Select, Textarea, Field, Alert, Card, CardHeader } from '@/components/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useRooms, useHotelToday } from '@/lib/hooks';
import { useAuth, useIsAdmin } from '@/auth/AuthContext';
import { isValidDate, nightsBetween, nightsLabel, addDays, fmtDate } from '@/lib/dates';
import type { AvailabilityResult, Conflict, Guest, Reservation } from '@/lib/types';
import { cn } from '@/lib/utils';

const schema = z
  .object({
    guestName: z.string().trim().min(2, "Guest's full name is required").max(120),
    phone: z.string().trim().min(5, 'Phone number is required').max(30).regex(/^\+?[\d\s\-()]{5,}$/, 'Enter a valid phone number'),
    email: z.union([z.string().trim().email('Enter a valid email address'), z.literal('')]),
    roomId: z.string().min(1, 'Choose a room or suite'),
    checkIn: z.string().refine(isValidDate, 'Choose a check-in date'),
    checkOut: z.string().refine(isValidDate, 'Choose a check-out date'),
    numberOfGuests: z.union([z.literal(''), z.coerce.number().int().min(1, 'At least 1').max(20, 'Maximum 20')]),
    notes: z.string().max(2000, 'Notes are limited to 2000 characters'),
    status: z.enum(['Reserved', 'Checked In']),
  })
  .refine((v) => !isValidDate(v.checkIn) || !isValidDate(v.checkOut) || v.checkOut > v.checkIn, {
    path: ['checkOut'],
    message: 'Check-out must be later than check-in',
  });
export type ReservationFormValues = z.infer<typeof schema>;

export function ReservationForm({ initial, onSubmit, submitLabel, existing }: {
  initial?: Partial<ReservationFormValues>;
  existing?: Reservation;
  submitLabel: string;
  onSubmit: (v: ReservationFormValues & { guestId: string | null }) => Promise<void>;
}) {
  const { user } = useAuth();
  const admin = useIsAdmin();
  const today = useHotelToday();
  const rooms = useRooms();
  const [serverError, setServerError] = useState<{ message: string; conflicts?: Conflict[] } | null>(null);
  const [linkedGuest, setLinkedGuest] = useState<Guest | null>(existing ? { ...existing.guest, createdAt: '' } : null);
  const [guestSearch, setGuestSearch] = useState('');

  const { register, handleSubmit, control, formState, setValue, setError } = useForm<ReservationFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      guestName: '', phone: '', email: '', roomId: '', checkIn: today, checkOut: addDays(today, 1), numberOfGuests: '', notes: '', status: 'Reserved',
      ...initial,
    },
  });
  const [roomId, checkIn, checkOut, status] = useWatch({ control, name: ['roomId', 'checkIn', 'checkOut', 'status'] });
  const datesOk = isValidDate(checkIn) && isValidDate(checkOut) && checkOut > checkIn;
  const nights = datesOk ? nightsBetween(checkIn, checkOut) : null;
  const room = rooms.data?.find((r) => r.id === roomId) ?? (existing && existing.room.id === roomId ? existing.room : undefined);

  // Live availability for the chosen dates (the server re-checks on save).
  const avail = useQuery({
    queryKey: ['availability', checkIn, checkOut, existing?.id],
    queryFn: () => api.get<AvailabilityResult>('/availability', { checkIn, checkOut, excludeId: existing?.id }),
    enabled: datesOk,
    staleTime: 10_000,
  });
  const availability = useMemo(() => new Map(avail.data?.rooms.map((r) => [r.id, r]) ?? []), [avail.data]);
  const selected = roomId ? availability.get(roomId) : undefined;
  const statusBlocks = !existing || ['Reserved', 'Checked In'].includes(existing.status);

  // Existing-guest lookup
  const guests = useQuery({
    queryKey: ['guest-lookup', guestSearch],
    queryFn: () => api.get<{ guests: Guest[] }>('/guests', { q: guestSearch, limit: 6 }).then((r) => r.guests),
    enabled: guestSearch.trim().length >= 2 && !linkedGuest,
  });

  useEffect(() => {
    if (checkIn !== today && status === 'Checked In') setValue('status', 'Reserved');
  }, [checkIn, today, status, setValue]);

  const pickGuest = (g: Guest) => {
    setLinkedGuest(g);
    setValue('guestName', g.fullName, { shouldValidate: true });
    setValue('phone', g.phone, { shouldValidate: true });
    setValue('email', g.email ?? '');
    setGuestSearch('');
  };

  const submit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      await onSubmit({ ...v, guestId: linkedGuest?.id ?? null });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ROOM_UNAVAILABLE') {
        setServerError({ message: e.message, conflicts: e.details as Conflict[] });
        avail.refetch();
      } else if (e instanceof ApiError && Array.isArray(e.details)) {
        for (const d of e.details as { field: string; message: string }[]) {
          const f = d.field === 'guestName' || d.field in v ? d.field : null;
          if (f) setError(f as keyof ReservationFormValues, { message: d.message });
        }
        setServerError({ message: e.message });
      } else {
        setServerError({ message: errorMessage(e) });
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  const err = formState.errors;
  const minCheckIn = admin ? undefined : today;

  return (
    <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {serverError && (
          <Alert>
            <p className="font-medium">{serverError.message.split('. It overlaps')[0]}.</p>
            {serverError.conflicts?.length ? (
              <ul className="mt-1 list-inside list-disc">
                {serverError.conflicts.map((c) => (
                  <li key={c.id}>{c.reference} — {c.guestName}, {fmtDate(c.checkIn)} → {fmtDate(c.checkOut)} ({c.status})</li>
                ))}
              </ul>
            ) : null}
          </Alert>
        )}

        <Card>
          <CardHeader title="Guest details" subtitle="Repeat guests are linked automatically by name and phone." />
          <div className="space-y-4 p-5">
            {linkedGuest ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-gold-300 bg-gold-100/50 px-3 py-2 text-sm">
                <span className="flex items-center gap-2"><UserCheck className="size-4 text-gold-700" /> Linked to guest record: <strong>{linkedGuest.fullName}</strong></span>
                <button type="button" className="rounded p-1 hover:bg-gold-100" onClick={() => setLinkedGuest(null)} aria-label="Unlink guest"><X className="size-4" /></button>
              </div>
            ) : (
              <div className="relative">
                <Field label="Find an existing guest (optional)" htmlFor="guest-search">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-600/60" />
                    <Input id="guest-search" className="pl-9" placeholder="Search by name or phone" value={guestSearch} onChange={(e) => setGuestSearch(e.target.value)} autoComplete="off" />
                  </div>
                </Field>
                {guests.data && guests.data.length > 0 && guestSearch.length >= 2 && (
                  <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-ink-100 bg-white shadow-lg">
                    {guests.data.map((g) => (
                      <li key={g.id}>
                        <button type="button" onClick={() => pickGuest(g)} className="flex w-full justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-ink-50">
                          <span className="font-medium">{g.fullName}</span>
                          <span className="text-ink-600">{g.phone} · {g.reservationCount} stay{g.reservationCount === 1 ? '' : 's'}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Guest's full name" htmlFor="guestName" required error={err.guestName?.message} className="sm:col-span-2">
                <Input id="guestName" aria-invalid={!!err.guestName} autoComplete="off" {...register('guestName')} />
              </Field>
              <Field label="Phone number" htmlFor="phone" required error={err.phone?.message}>
                <Input id="phone" type="tel" inputMode="tel" aria-invalid={!!err.phone} autoComplete="off" {...register('phone')} />
              </Field>
              <Field label="Email address" htmlFor="email" error={err.email?.message}>
                <Input id="email" type="email" aria-invalid={!!err.email} autoComplete="off" {...register('email')} />
              </Field>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Stay" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Check-in date" htmlFor="checkIn" required error={err.checkIn?.message}>
              <Input id="checkIn" type="date" min={minCheckIn} aria-invalid={!!err.checkIn} {...register('checkIn')} />
            </Field>
            <Field label="Check-out date" htmlFor="checkOut" required error={err.checkOut?.message}>
              <Input id="checkOut" type="date" min={isValidDate(checkIn) ? addDays(checkIn, 1) : undefined} aria-invalid={!!err.checkOut} {...register('checkOut')} />
            </Field>
            <Field label="Room or suite" htmlFor="roomId" required error={err.roomId?.message}>
              <Select id="roomId" aria-invalid={!!err.roomId} {...register('roomId')}>
                <option value="">Select a room…</option>
                {['Deluxe Room', 'Executive Room', 'Business Suite', 'Presidential Suite'].map((cat) => (
                  <optgroup key={cat} label={cat}>
                    {rooms.data?.filter((r) => r.category === cat).map((r) => {
                      const a = availability.get(r.id);
                      return (
                        <option key={r.id} value={r.id}>
                          {r.name}{datesOk && a ? (a.available ? ' — available' : ' — booked') : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Field label="Room category" htmlFor="category">
              <Input id="category" value={room?.category ?? ''} placeholder="Filled in automatically" readOnly disabled />
            </Field>
            <Field label="Number of guests" htmlFor="numberOfGuests" error={err.numberOfGuests?.message}>
              <Input id="numberOfGuests" type="number" min={1} max={20} inputMode="numeric" {...register('numberOfGuests')} />
            </Field>
            {!existing && (
              <Field label="Reservation status" htmlFor="status" hint={checkIn === today ? 'Choose "Checked In" for a walk-in arriving now.' : 'Guests can be checked in on their arrival date.'}>
                <Select id="status" {...register('status')}>
                  <option value="Reserved">Reserved</option>
                  <option value="Checked In" disabled={checkIn !== today}>Checked In</option>
                </Select>
              </Field>
            )}
            <Field label="Special requests or notes" htmlFor="notes" error={err.notes?.message} className="sm:col-span-2">
              <Textarea id="notes" {...register('notes')} />
            </Field>
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <Card className="lg:sticky lg:top-6">
          <CardHeader title="Summary" />
          <dl className="space-y-3 p-5 text-sm">
            <Row label="Reference">{existing?.reference ?? <span className="text-ink-600/70">Generated on save</span>}</Row>
            <Row label="Room">{room ? `${room.name} · ${room.category}` : '—'}</Row>
            <Row label="Dates">{datesOk ? `${fmtDate(checkIn)} → ${fmtDate(checkOut)}` : '—'}</Row>
            <Row label="Length of stay"><span className="font-semibold">{nights ? nightsLabel(nights) : '—'}</span></Row>
            <Row label={existing ? 'Created by' : 'Recorded by'}>{existing?.createdBy?.name ?? user?.name}</Row>
            {existing && <Row label="Status">{existing.status}</Row>}
          </dl>
          {datesOk && roomId && statusBlocks && (
            <div className={cn('mx-5 mb-5 flex items-start gap-2 rounded-lg px-3 py-2 text-sm', avail.isFetching ? 'bg-ink-50 text-ink-700' : selected?.available ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800')}>
              {avail.isFetching ? 'Checking availability…' : selected?.available ? (
                <><CheckCircle2 className="mt-0.5 size-4 shrink-0" /> {room?.name} is available for these dates.</>
              ) : selected ? (
                <><AlertTriangle className="mt-0.5 size-4 shrink-0" /> <span>Booked: {selected.conflicts.map((c) => `${c.guestName} (${fmtDate(c.checkIn)} → ${fmtDate(c.checkOut)})`).join('; ')}</span></>
              ) : null}
            </div>
          )}
          <div className="border-t border-ink-100 p-5">
            <Button type="submit" variant="gold" size="lg" className="w-full" loading={formState.isSubmitting}>{submitLabel}</Button>
          </div>
        </Card>
      </div>
    </form>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink-600/80">{label}</dt>
      <dd className="text-right font-medium text-ink-900">{children}</dd>
    </div>
  );
}
