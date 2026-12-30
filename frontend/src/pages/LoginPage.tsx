import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Glasses, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { clearSupabaseConfig, getSupabaseConfig, saveSupabaseConfig } from '../lib/supabase';
import { storeApi } from '../lib/store';
import type { AuthorizedUser } from '../types';
import { AlertBanner, Badge, Button, Card, Field, inputCls, statusTone } from '../components/ui';

export function LoginPage() {
  const { signInWithGoogle, signInWithAuthorizedEmail, authError, refreshAuth } = useAuth();
  const cfg = getSupabaseConfig();

  const [email, setEmail] = useState('');
  const [users, setUsers] = useState<AuthorizedUser[]>([]);
  const [showSetup, setShowSetup] = useState(false);
  const [sbUrl, setSbUrl] = useState(cfg.url);
  const [sbKey, setSbKey] = useState(cfg.anonKey);
  const [srvUrl, setSrvUrl] = useState(cfg.serverUrl);
  const [notice, setNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    storeApi.listAuthorizedUsers().then(setUsers).catch(() => setUsers([]));
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sbUrl.trim() || !sbKey.trim()) {
      setNotice({ tone: 'error', text: 'Provide both Supabase Project URL and Publishable/Anon Key.' });
      return;
    }
    saveSupabaseConfig(sbUrl, sbKey, srvUrl);
    await refreshAuth();
    setNotice({ tone: 'success', text: 'Supabase connection saved. You can now sign in with Google (Gmail).' });
  };

  const handleClearConfig = () => {
    clearSupabaseConfig();
    setSbUrl('');
    setSbKey('');
    setNotice({ tone: 'info', text: 'Saved Supabase override cleared.' });
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    await signInWithAuthorizedEmail(email);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-700 text-white shadow-sm">
            <Glasses className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">OPTIVISION</h1>
          <p className="mt-1 text-sm text-slate-600">
            Optical Store POS, Prescriptions, CRM & Automated Push
          </p>
        </div>

        {(authError || notice) && (
          <AlertBanner
            tone={authError ? 'error' : notice?.tone || 'info'}
            message={authError || notice?.text || ''}
            onClose={() => setNotice(null)}
          />
        )}

        <Card title="Staff Sign In" subtitle="Google Authentication for Admin, Owner & Cashier">
          <div className="space-y-4">
            <Button
              type="button"
              onClick={signInWithGoogle}
              className="w-full py-2.5"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              Continue with Google (Gmail)
            </Button>

            {!cfg.configured && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Supabase Google OAuth is not configured on this browser yet. Connect your Supabase credentials below, or sign in with an authorized Gmail address directly.
              </p>
            )}

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-2 text-slate-500">Or authorized Gmail sign-in</span>
              </div>
            </div>

            <form onSubmit={handleEmailSignIn} className="space-y-3">
              <Field label="Authorized Gmail Address" required>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@gmail.com"
                    className={`${inputCls} pl-9`}
                  />
                </div>
              </Field>
              <Button type="submit" variant="secondary" className="w-full">
                Sign In with Gmail
              </Button>
            </form>

            {users.length > 0 && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <ShieldCheck className="h-3.5 w-3.5 text-blue-700" />
                  Authorized Staff Accounts
                </p>
                <div className="space-y-1.5">
                  {users.slice(0, 5).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => signInWithAuthorizedEmail(u.email)}
                      className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs hover:bg-slate-50"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-semibold text-slate-800">{u.full_name}</span>
                        <span className="ml-1.5 text-slate-500">({u.email})</span>
                      </span>
                      <Badge tone={statusTone(u.role)}>{u.role}</Badge>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>

        <div className="rounded-xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setShowSetup((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <KeyRound className="h-3.5 w-3.5 text-blue-700" />
              Supabase & Server Connection ({cfg.configured ? 'Connected' : 'Configure'})
            </span>
            {showSetup ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showSetup && (
            <form onSubmit={handleSaveConfig} className="space-y-3 border-t border-slate-100 p-4">
              <Field label="Supabase Project URL">
                <input
                  value={sbUrl}
                  onChange={(e) => setSbUrl(e.target.value)}
                  placeholder="https://xxxxx.supabase.co"
                  className={inputCls}
                />
              </Field>
              <Field label="Supabase Publishable / Anon Key">
                <input
                  value={sbKey}
                  onChange={(e) => setSbKey(e.target.value)}
                  placeholder="sb_publishable_... or eyJ..."
                  className={inputCls}
                />
              </Field>
              <Field label="Node Server URL (for Push & AI API)">
                <input
                  value={srvUrl}
                  onChange={(e) => setSrvUrl(e.target.value)}
                  placeholder="http://localhost:4000"
                  className={inputCls}
                />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" size="sm">
                  Save Connection
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={handleClearConfig}>
                  Clear
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
