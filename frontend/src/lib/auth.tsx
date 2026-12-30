import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthorizedUser, UserRole } from '../types';
import { getSupabase } from './supabase';
import { storeApi } from './store';

const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  ADMIN: [
    'dashboard:view',
    'pos:operate',
    'products:view',
    'products:manage',
    'customers:view',
    'customers:manage',
    'prescriptions:view',
    'prescriptions:manage',
    'communications:manage',
    'reports:view',
    'settings:manage',
    'users:manage',
  ],
  OWNER: [
    'dashboard:view',
    'pos:operate',
    'products:view',
    'products:manage',
    'customers:view',
    'customers:manage',
    'prescriptions:view',
    'prescriptions:manage',
    'communications:manage',
    'reports:view',
    'settings:manage',
  ],
  CASHIER: [
    'dashboard:view',
    'pos:operate',
    'products:view',
    'customers:view',
    'customers:manage',
    'prescriptions:view',
    'communications:manage',
  ],
};

const SESSION_KEY = 'optivision_auth_session_v2';

interface AuthContextValue {
  user: AuthorizedUser | null;
  loading: boolean;
  authError: string | null;
  hasPermission: (perm: string) => boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithAuthorizedEmail: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthorizedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const resolveSupabaseUser = async () => {
    const sb = getSupabase();
    if (sb) {
      const { data: sessionData, error: sessionErr } = await sb.auth.getSession();
      if (sessionErr) {
        setAuthError(sessionErr.message);
        setUser(null);
        setLoading(false);
        return;
      }
      const sbEmail = sessionData.session?.user?.email;
      if (sbEmail) {
        const allowRow = await storeApi.findAuthorizedUserByEmail(sbEmail);
        if (!allowRow || !allowRow.is_active) {
          setAuthError(
            `Google account "${sbEmail}" is not in the authorized OPTIVISION staff allowlist. Ask the Admin to add your Gmail in Settings & Roles.`
          );
          await sb.auth.signOut();
          setUser(null);
        } else {
          setAuthError(null);
          setUser(allowRow);
        }
        setLoading(false);
        return;
      }
    }

    try {
      const savedEmail = localStorage.getItem(SESSION_KEY);
      if (savedEmail) {
        const match = await storeApi.findAuthorizedUserByEmail(savedEmail);
        if (match && match.is_active) {
          setUser(match);
        } else {
          localStorage.removeItem(SESSION_KEY);
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    resolveSupabaseUser();

    const sb = getSupabase();
    const subscription = sb
      ? sb.auth.onAuthStateChange((_event, _session) => {
          if (active) resolveSupabaseUser();
        }).data.subscription
      : null;

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    const sb = getSupabase();
    if (!sb) {
      setAuthError(
        'Connect your Supabase URL and Publishable/Anon key below first, with Google Provider enabled in Supabase Authentication.'
      );
      return;
    }
    const redirectTo = window.location.origin + window.location.pathname;
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) {
      if (error.message.toLowerCase().includes('provider') || error.message.toLowerCase().includes('enabled')) {
        setAuthError(
          'Google Sign-In is not enabled yet in Supabase Authentication. Enable the Google provider in your Supabase Dashboard or use authorized staff Gmail sign-in below.'
        );
      } else {
        setAuthError(error.message);
      }
    }
  };

  const signInWithAuthorizedEmail = async (email: string) => {
    setAuthError(null);
    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      setAuthError('Enter your authorized Gmail address.');
      return;
    }
    const found = await storeApi.findAuthorizedUserByEmail(normalized);
    if (!found || !found.is_active) {
      setAuthError(
        `Gmail "${normalized}" is not authorized or is deactivated. Contact Admin to grant Admin, Owner, or Cashier access.`
      );
      return;
    }
    localStorage.setItem(SESSION_KEY, found.email);
    setUser(found);
  };

  const logout = async () => {
    localStorage.removeItem(SESSION_KEY);
    const sb = getSupabase();
    if (sb) {
      await sb.auth.signOut().catch(() => undefined);
    }
    setUser(null);
    setAuthError(null);
  };

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      authError,
      hasPermission: (perm: string) => {
        if (!user) return false;
        return ROLE_PERMISSIONS[user.role]?.includes(perm) ?? false;
      },
      signInWithGoogle,
      signInWithAuthorizedEmail,
      logout,
      refreshAuth: resolveSupabaseUser,
    }),
    [user, loading, authError]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
