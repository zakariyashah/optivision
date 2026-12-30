import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const STORAGE_KEY = 'optivision_supabase_cfg_v2';

// Public client configuration (publishable key only — never store secret/service_role keys in frontend)
export const DEFAULT_SUPABASE_URL = 'https://cxvemgnlvfremcpwoths.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_IYl6rz2Vo-6f1C3YYuHryA_H-9bHBuU';
export const DEFAULT_SERVER_URL = 'http://localhost:4000';

interface StoredConfig {
  url?: string;
  anonKey?: string;
  serverUrl?: string;
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

function readStored(): StoredConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getSupabaseConfig(): {
  url: string;
  anonKey: string;
  serverUrl: string;
  configured: boolean;
} {
  const stored = readStored();
  const envUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const envServer = (import.meta.env.VITE_SERVER_URL || '').trim();

  const url = (stored.url || envUrl || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, '');
  const anonKey = (stored.anonKey || envKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();
  const serverUrl = (stored.serverUrl || envServer || DEFAULT_SERVER_URL).trim().replace(/\/+$/, '');

  const looksValid =
    /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) &&
    !url.includes('your-project-ref') &&
    anonKey.length > 20 &&
    !anonKey.includes('your-supabase');

  return {
    url,
    anonKey,
    serverUrl,
    configured: looksValid,
  };
}

export function saveSupabaseConfig(url: string, anonKey: string, serverUrl?: string): void {
  const existing = readStored();
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      url: url.trim().replace(/\/+$/, ''),
      anonKey: anonKey.trim(),
      serverUrl: (serverUrl ?? existing.serverUrl ?? DEFAULT_SERVER_URL).trim().replace(/\/+$/, ''),
    })
  );
  cachedClient = null;
  cachedSignature = '';
}

export function clearSupabaseConfig(): void {
  localStorage.removeItem(STORAGE_KEY);
  cachedClient = null;
  cachedSignature = '';
}

export function getSupabase(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.configured) return null;
  const sig = `${cfg.url}|${cfg.anonKey}`;
  if (!cachedClient || cachedSignature !== sig) {
    cachedClient = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
    cachedSignature = sig;
  }
  return cachedClient;
}
