import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Button, Card, CardHeader, PageHeader, Spinner, ErrorState, Field, Input, Alert } from '@/components/ui';
import { useSettings } from '@/lib/hooks';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/dates';

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const validTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const schema = z.object({
  hotelName: z.string().trim().min(2, 'Hotel name is required').max(100),
  timezone: z.string().refine(validTz, 'Unknown time zone, e.g. Africa/Lagos'),
  checkInTime: time,
  checkOutTime: time,
  allowSameDayTurnover: z.boolean(),
});
type Form = z.infer<typeof schema>;

export default function SettingsPage() {
  const s = useSettings();
  const qc = useQueryClient();
  const form = useForm<Form>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (s.data) form.reset(s.data.settings);
  }, [s.data, form]);
  const m = useMutation({
    mutationFn: (v: Form) => api.put('/settings', v),
    onSuccess: () => {
      toast.success('Settings saved.');
      qc.invalidateQueries();
    },
  });
  if (s.isLoading) return <Spinner />;
  if (s.error) return <ErrorState error={s.error} onRetry={() => s.refetch()} />;
  const e = form.formState.errors;

  return (
    <>
      <PageHeader title="Settings" subtitle="System-wide configuration. Changes are recorded in the activity log." />
      <form onSubmit={form.handleSubmit((v) => m.mutate(v))} className="max-w-2xl space-y-6" noValidate>
        {m.error && <Alert>{errorMessage(m.error)}</Alert>}
        <Card>
          <CardHeader title="Hotel" />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Hotel name" htmlFor="st-name" error={e.hotelName?.message} className="sm:col-span-2">
              <Input id="st-name" {...form.register('hotelName')} />
            </Field>
            <Field
              label="Time zone"
              htmlFor="st-tz"
              error={e.timezone?.message}
              hint={`Decides what "today" means for arrivals and departures. Today is ${fmtDate(s.data!.today)}.`}
              className="sm:col-span-2"
            >
              <Input id="st-tz" placeholder="Africa/Lagos" {...form.register('timezone')} />
            </Field>
            <Field label="Standard check-in time" htmlFor="st-ci" error={e.checkInTime?.message}><Input id="st-ci" type="time" {...form.register('checkInTime')} /></Field>
            <Field label="Standard check-out time" htmlFor="st-co" error={e.checkOutTime?.message}><Input id="st-co" type="time" {...form.register('checkOutTime')} /></Field>
          </div>
        </Card>
        <Card>
          <CardHeader title="Booking rules" />
          <div className="p-5">
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-ink-900" {...form.register('allowSameDayTurnover')} />
              <span>
                <span className="font-medium text-ink-900">Allow same-day turnover</span>
                <span className="block text-ink-600">
                  A new guest may check in on the day the previous guest checks out of the same room. Turn this off if rooms need a full day between stays.
                </span>
              </span>
            </label>
          </div>
        </Card>
        <Button type="submit" loading={m.isPending} disabled={!form.formState.isDirty}>Save settings</Button>
      </form>
    </>
  );
}
