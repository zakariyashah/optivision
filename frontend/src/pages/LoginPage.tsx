import React, { useState } from 'react';
import { Glasses, Mail } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { AlertBanner, Button, Card, Field, inputCls } from '../components/ui';

export function LoginPage() {
  const { signInWithGoogle, signInWithAuthorizedEmail, authError } = useAuth();
  const [email, setEmail] = useState('');
  const [showEmailForm, setShowEmailForm] = useState(false);

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    await signInWithAuthorizedEmail(email);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-700 text-white shadow-sm">
            <Glasses className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">OPTIVISION</h1>
          <p className="mt-1 text-sm text-slate-600">
            Optical Store Management, POS & CRM
          </p>
        </div>

        {authError && <AlertBanner tone="error" message={authError} />}

        <Card title="Sign In" subtitle="Sign in with your authorized Google account">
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

            <div className="text-center">
              <button
                type="button"
                onClick={() => setShowEmailForm((v) => !v)}
                className="text-xs font-medium text-slate-500 hover:text-blue-700 hover:underline"
              >
                {showEmailForm ? 'Hide Gmail entry' : 'Use authorized staff Gmail'}
              </button>
            </div>

            {showEmailForm && (
              <form onSubmit={handleEmailSignIn} className="space-y-3 border-t border-slate-100 pt-3">
                <Field label="Authorized Gmail Address" required>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@gmail.com"
                      className={`${inputCls} pl-9`}
                    />
                  </div>
                </Field>
                <Button type="submit" variant="secondary" className="w-full">
                  Sign In with Gmail
                </Button>
              </form>
            )}
          </div>
        </Card>

        <p className="text-center text-xs text-slate-500">
          Role-protected access for Admin, Store Owner & Cashier
        </p>
      </div>
    </div>
  );
}
