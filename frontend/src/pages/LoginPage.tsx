import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Glasses, Server } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api, getApiMode, getRemoteApiUrl, setServerConfig, testRemoteHealth, type ApiMode } from '../lib/api';
import { AlertBanner, Badge, Button, Field, Modal, inputCls } from '../components/ui';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginValues = z.infer<typeof loginSchema>;

const BROWSER_ROLES = [
  { role: 'OWNER', email: 'owner@optivision.in', pass: 'OwnerPass!123' },
  { role: 'MANAGER', email: 'manager@optivision.in', pass: 'Password!123' },
  { role: 'CASHIER', email: 'cashier@optivision.in', pass: 'Password!123' },
  { role: 'OPTOMETRIST', email: 'optom@optivision.in', pass: 'Password!123' },
  { role: 'INVENTORY_MANAGER', email: 'inventory@optivision.in', pass: 'Password!123' },
];

export function LoginPage() {
  const { login } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ApiMode>(getApiMode());
  const [remoteUrl, setRemoteUrl] = useState(getRemoteApiUrl());
  const [healthMsg, setHealthMsg] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  const handleModeChange = (nextMode: ApiMode) => {
    setMode(nextMode);
    setServerConfig(nextMode, remoteUrl);
    setError(null);
  };

  const onSubmit = async (data: LoginValues) => {
    setError(null);
    setServerConfig(mode, remoteUrl);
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
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Glasses className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">OPTIVISION</h1>
              <p className="text-xs text-slate-500">Optical Store ERP, POS &amp; Automation</p>
            </div>
          </div>
          <Badge tone={mode === 'browser' ? 'info' : 'success'}>
            {mode === 'browser' ? 'Browser Store Mode' : 'FastAPI Server'}
          </Badge>
        </div>

        <AlertBanner kind="error" message={error} onClose={() => setError(null)} />

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Server className="h-3.5 w-3.5" /> Connection Mode
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => handleModeChange('browser')}
                className={`rounded-md px-2.5 py-1 font-medium ${mode === 'browser' ? 'bg-blue-700 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
              >
                Browser Standalone
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('remote')}
                className={`rounded-md px-2.5 py-1 font-medium ${mode === 'remote' ? 'bg-blue-700 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
              >
                FastAPI Backend
              </button>
            </div>
          </div>
          {mode === 'remote' ? (
            <div className="mt-2 space-y-2">
              <div className="flex gap-1.5">
                <input
                  value={remoteUrl}
                  onChange={(e) => {
                    setRemoteUrl(e.target.value);
                    setServerConfig('remote', e.target.value);
                  }}
                  placeholder="https://optivision-api.onrender.com/api"
                  className={`${inputCls} flex-1 py-1.5 text-xs`}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    setHealthMsg(null);
                    setError(null);
                    try {
                      const h = await testRemoteHealth(remoteUrl);
                      setHealthMsg(`Connected to ${h.service} (${h.status}, ${h.timezone})`);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Cannot reach FastAPI server (check URL & CORS)');
                    }
                  }}
                >
                  Test
                </Button>
              </div>
              {healthMsg && <p className="font-medium text-emerald-700">{healthMsg}</p>}
            </div>
          ) : (
            <p className="mt-1.5 text-slate-500">
              Persisted locally in your browser so all POS, Orders, Rx, Inventory &amp; Reports work immediately on GitHub Pages.
            </p>
          )}
        </div>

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

        {mode === 'browser' && (
          <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/60 p-3.5 text-xs">
            <p className="font-semibold text-blue-950">Quick Fill Role Account (Browser Mode)</p>
            <p className="mt-0.5 text-blue-800">Click any role below to test role-based permissions &amp; sign in:</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {BROWSER_ROLES.map((r) => (
                <button
                  key={r.role}
                  type="button"
                  onClick={() => {
                    setValue('email', r.email);
                    setValue('password', r.pass);
                  }}
                  className="rounded-md border border-blue-200 bg-white px-2.5 py-1 font-medium text-blue-800 hover:bg-blue-100"
                >
                  {r.role.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>
        )}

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
