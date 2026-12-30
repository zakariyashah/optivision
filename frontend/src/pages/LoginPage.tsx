import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Glasses } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { AlertBanner, Button, Field, Modal, inputCls } from '../components/ui';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (data: LoginValues) => {
    setError(null);
    try {
      await login(data.email, data.password);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sign in');
    }
  };

  const submitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMsg(null);
    try {
      const res = await api.post<{ message: string }>('/auth/forgot-password', { email: resetEmail });
      setResetMsg(res.message);
    } catch (err) {
      setResetMsg(err instanceof Error ? err.message : 'Failed to request reset');
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Glasses className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">OPTIVISION</h1>
            <p className="text-xs text-slate-500">Optical Store ERP, POS &amp; Automation</p>
          </div>
        </div>

        <AlertBanner kind="error" message={error} onClose={() => setError(null)} />

        <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4">
          <Field label="Work Email" error={errors.email?.message}>
            <input {...register('email')} type="email" placeholder="owner@optivision.in" className={inputCls} />
          </Field>

          <Field label="Password" error={errors.password?.message}>
            <input {...register('password')} type="password" placeholder="••••••••" className={inputCls} />
          </Field>

          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? 'Signing in…' : 'Sign in to OPTIVISION'}
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
          <button type="button" onClick={() => setResetOpen(true)} className="font-medium text-blue-700 hover:underline">
            Forgot password?
          </button>
          <span>IST · INR (₹)</span>
        </div>
      </div>

      <Modal open={resetOpen} title="Reset Password" onClose={() => setResetOpen(false)} maxWidth="max-w-md">
        <form onSubmit={submitReset} className="space-y-4">
          <AlertBanner kind="info" message={resetMsg} />
          <Field label="Registered Account Email">
            <input
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="you@optivision.in"
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setResetOpen(false)}>
              Close
            </Button>
            <Button type="submit">Request Reset</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
