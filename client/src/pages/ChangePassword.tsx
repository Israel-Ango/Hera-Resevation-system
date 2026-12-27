import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ShieldCheck } from 'lucide-react';
import { useAuth, homePath } from '@/auth/AuthContext';
import { Button, Input, Field, Alert, Card } from '@/components/ui';
import { Logo } from '@/components/layout/AppLayout';
import { api, errorMessage } from '@/lib/api';
import type { User } from '@/lib/types';

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z
      .string()
      .min(8, 'At least 8 characters')
      .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Use both letters and numbers'),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a different password' });
type Form = z.infer<typeof schema>;

export default function ChangePasswordPage() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema) });
  const forced = !!user?.mustChangePassword;

  const onSubmit = async (v: Form) => {
    setError(null);
    try {
      const { user: u } = await api.post<{ user: User }>('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword });
      setUser(u);
      toast.success('Password updated.');
      navigate(homePath(u), { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="screen-enter w-full max-w-md">
        <div className="mb-6"><Logo /></div>
        <Card className="p-6">
          <div className="mb-5 flex items-start gap-3">
            <div className="rounded-lg bg-gold-100 p-2 text-gold-700"><ShieldCheck className="size-5" /></div>
            <div>
              <h1 className="font-display text-xl text-ink-900">{forced ? 'Set a new password' : 'Change password'}</h1>
              <p className="text-sm text-ink-600/80">
                {forced
                  ? 'You signed in with a temporary password. Choose a private password before continuing.'
                  : `Signed in as ${user?.username}.`}
              </p>
            </div>
          </div>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            {error && <Alert>{error}</Alert>}
            <Field label="Current password" htmlFor="cur" error={formState.errors.currentPassword?.message}>
              <Input id="cur" type="password" autoComplete="current-password" {...register('currentPassword')} />
            </Field>
            <Field label="New password" htmlFor="new" error={formState.errors.newPassword?.message} hint="At least 8 characters, with letters and numbers.">
              <Input id="new" type="password" autoComplete="new-password" {...register('newPassword')} />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm" error={formState.errors.confirm?.message}>
              <Input id="confirm" type="password" autoComplete="new-password" {...register('confirm')} />
            </Field>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="submit" loading={formState.isSubmitting}>Update password</Button>
              {forced ? (
                <Button variant="ghost" onClick={() => logout().then(() => navigate('/login'))}>Sign out</Button>
              ) : (
                <Link to={user ? homePath(user) : '/'}><Button variant="ghost">Cancel</Button></Link>
              )}
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
