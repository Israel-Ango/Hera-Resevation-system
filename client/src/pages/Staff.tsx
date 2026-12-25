import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { UserPlus, KeyRound, UserX, UserCheck } from 'lucide-react';
import { Button, Card, PageHeader, Spinner, ErrorState, Table, Th, Td, Badge, Modal, Field, Input, Select, Alert, ConfirmDialog } from '@/components/ui';
import { useAuth } from '@/auth/AuthContext';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/dates';
import type { User } from '@/lib/types';

const password = z
  .string()
  .min(8, 'At least 8 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Use letters and numbers');
const createSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(100),
  username: z
    .string()
    .trim()
    .min(3, 'At least 3 characters')
    .max(50)
    .regex(/^[A-Za-z0-9._-]+$/, 'Letters, numbers, dots, dashes and underscores only'),
  role: z.enum(['Receptionist', 'Administrator']),
  temporaryPassword: password,
});
type CreateForm = z.infer<typeof createSchema>;

export default function StaffPage() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<User | null>(null);
  const [toggling, setToggling] = useState<User | null>(null);
  const [tempPw, setTempPw] = useState('');
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<{ users: User[] }>('/users').then((r) => r.users) });
  const form = useForm<CreateForm>({ resolver: zodResolver(createSchema), defaultValues: { role: 'Receptionist' } });

  const create = useMutation({
    mutationFn: (v: CreateForm) => api.post('/users', v),
    onSuccess: () => {
      toast.success('Account created. Share the temporary password privately; it must be changed at first sign-in.');
      qc.invalidateQueries({ queryKey: ['users'] });
      setCreating(false);
    },
  });
  const reset = useMutation({
    mutationFn: () => api.post(`/users/${resetting!.id}/reset-password`, { temporaryPassword: tempPw }),
    onSuccess: () => {
      toast.success(`Password reset for ${resetting!.username}. They must change it at next sign-in.`);
      qc.invalidateQueries({ queryKey: ['users'] });
      setResetting(null);
    },
  });
  const toggle = useMutation({
    mutationFn: (u: User) => api.patch(`/users/${u.id}`, { status: u.status === 'Active' ? 'Inactive' : 'Active' }),
    onSuccess: () => {
      toast.success('Account updated.');
      qc.invalidateQueries({ queryKey: ['users'] });
      setToggling(null);
    },
  });
  const pwValid = password.safeParse(tempPw).success;

  return (
    <>
      <PageHeader
        title="Staff accounts"
        subtitle="Create front-desk accounts, deactivate staff who leave, and issue password resets. Passwords are never displayed."
        actions={
          <Button
            variant="gold"
            onClick={() => {
              form.reset({ name: '', username: '', role: 'Receptionist', temporaryPassword: '' });
              create.reset();
              setCreating(true);
            }}
          >
            <UserPlus className="size-4" /> New account
          </Button>
        }
      />
      <Card>
        {users.isLoading ? <Spinner /> : users.error ? <ErrorState error={users.error} /> : (
          <Table>
            <thead>
              <tr><Th>Name</Th><Th>Username</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th><Th className="text-right">Actions</Th></tr>
            </thead>
            <tbody>
              {users.data!.map((u) => (
                <tr key={u.id} className="hover:bg-ink-50/40">
                  <Td className="font-medium">
                    {u.name}
                    {u.id === me?.id && <span className="ml-2 text-xs text-ink-600">(you)</span>}
                  </Td>
                  <Td className="font-mono text-xs">{u.username}</Td>
                  <Td>{u.role === 'Administrator' ? <Badge tone="gold">Administrator</Badge> : <Badge>Receptionist</Badge>}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {u.status === 'Active' ? <Badge tone="green">Active</Badge> : <Badge tone="gray">Inactive</Badge>}
                      {u.mustChangePassword && <Badge tone="red">Password change pending</Badge>}
                    </div>
                  </Td>
                  <Td className="text-xs text-ink-600">{fmtDateTime(u.lastLogin)}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => { setTempPw(''); reset.reset(); setResetting(u); }}>
                        <KeyRound className="size-3.5" /> Reset password
                      </Button>
                      {u.id !== me?.id && (
                        <Button size="sm" variant="ghost" className={u.status === 'Active' ? 'text-red-700' : ''} onClick={() => { toggle.reset(); setToggling(u); }}>
                          {u.status === 'Active' ? <><UserX className="size-3.5" /> Deactivate</> : <><UserCheck className="size-3.5" /> Reactivate</>}
                        </Button>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New staff account"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            <Button onClick={form.handleSubmit((v) => create.mutate(v))} loading={create.isPending}>Create account</Button>
          </>
        }
      >
        <form className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate(v))} noValidate>
          {create.error && <Alert>{errorMessage(create.error)}</Alert>}
          <Field label="Full name" htmlFor="s-name" required error={form.formState.errors.name?.message}>
            <Input id="s-name" {...form.register('name')} />
          </Field>
          <Field label="Username" htmlFor="s-user" required error={form.formState.errors.username?.message}>
            <Input id="s-user" autoComplete="off" {...form.register('username')} />
          </Field>
          <Field label="Role" htmlFor="s-role">
            <Select id="s-role" {...form.register('role')}><option>Receptionist</option><option>Administrator</option></Select>
          </Field>
          <Field label="Temporary password" htmlFor="s-pw" required error={form.formState.errors.temporaryPassword?.message} hint="The staff member must change it at first sign-in.">
            <Input id="s-pw" type="password" autoComplete="new-password" {...form.register('temporaryPassword')} />
          </Field>
        </form>
      </Modal>

      <Modal
        open={!!resetting}
        onClose={() => setResetting(null)}
        title={`Reset password · ${resetting?.username ?? ''}`}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setResetting(null)}>Cancel</Button>
            <Button onClick={() => reset.mutate()} disabled={!pwValid} loading={reset.isPending}>Reset password</Button>
          </>
        }
      >
        <div className="space-y-4">
          {reset.error && <Alert>{errorMessage(reset.error)}</Alert>}
          <p className="text-sm text-ink-700">
            Set a temporary password. Their current sessions end immediately and they must choose a new password at next sign-in.
          </p>
          <Field label="Temporary password" htmlFor="r-pw" hint="At least 8 characters with letters and numbers." error={tempPw && !pwValid ? 'At least 8 characters with letters and numbers' : undefined}>
            <Input id="r-pw" type="password" autoComplete="new-password" value={tempPw} onChange={(e) => setTempPw(e.target.value)} />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!toggling}
        onClose={() => setToggling(null)}
        onConfirm={() => toggling && toggle.mutate(toggling)}
        title={toggling?.status === 'Active' ? 'Deactivate account?' : 'Reactivate account?'}
        confirmLabel={toggling?.status === 'Active' ? 'Deactivate' : 'Reactivate'}
        tone={toggling?.status === 'Active' ? 'danger' : 'primary'}
        loading={toggle.isPending}
      >
        <p>
          {toggling?.status === 'Active'
            ? `${toggling?.name} will be signed out and can no longer sign in. Their past records are kept.`
            : `${toggling?.name} will be able to sign in again.`}
        </p>
        {toggle.error && <div className="mt-3"><Alert>{errorMessage(toggle.error)}</Alert></div>}
      </ConfirmDialog>
    </>
  );
}
