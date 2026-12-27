import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { LogIn } from 'lucide-react';
import { useAuth, homePath } from '@/auth/AuthContext';
import { Button, Input, Field, Alert, Spinner } from '@/components/ui';
import { Logo, LotusMark } from '@/components/layout/AppLayout';
import { errorMessage } from '@/lib/api';

const schema = z.object({
  username: z.string().trim().min(1, 'Enter your username'),
  password: z.string().min(1, 'Enter your password'),
});
type Form = z.infer<typeof schema>;

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema) });

  if (loading) return <Spinner className="min-h-screen" />;
  if (user) return <Navigate to={user.mustChangePassword ? '/change-password' : homePath(user)} replace />;

  const onSubmit = async (v: Form) => {
    setError(null);
    try {
      const u = await login(v.username, v.password);
      navigate(u.mustChangePassword ? '/change-password' : homePath(u), { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-ink-900 via-ink-900 to-ink-800 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <LotusMark className="pointer-events-none absolute -bottom-24 -right-28 h-[30rem] w-[36rem] text-gold-500/10" />
        <Logo light />
        <div className="screen-enter relative max-w-md">
          <p className="font-display text-5xl leading-tight text-ivory">Every stay, carefully recorded.</p>
          <p className="mt-4 text-ink-100/70">
            The internal reservation desk for Hera Hospitality — twelve rooms and suites, from Room 1 to Zeus.
          </p>
        </div>
        <p className="text-xs text-ink-100/50">Authorised staff only. All activity is logged.</p>
      </div>

      <div className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="screen-enter w-full max-w-sm [animation-delay:120ms]">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h1 className="font-display text-3xl text-ink-900">Staff sign in</h1>
          <p className="mt-1 text-sm text-ink-600/80">Use the account issued by your administrator.</p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4" noValidate>
            {error && <Alert>{error}</Alert>}
            <Field label="Username" htmlFor="username" error={formState.errors.username?.message}>
              <Input id="username" autoComplete="username" autoFocus aria-invalid={!!formState.errors.username} {...register('username')} />
            </Field>
            <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
              <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!formState.errors.password} {...register('password')} />
            </Field>
            <Button type="submit" className="w-full" size="lg" loading={formState.isSubmitting}>
              <LogIn className="size-4" /> Sign in
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
