import { generateLocalDownloadBlob, handleLocalRequest } from './localEngine';

const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export type ApiMode = 'remote' | 'browser';

function readApiParamFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const hashPart = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
  const hashParams = new URLSearchParams(hashPart);
  return search.get('api') || hashParams.get('api');
}

export function initApiFromUrl() {
  const param = readApiParamFromUrl();
  if (param && /^https?:\/\//i.test(param.trim())) {
    const clean = param.trim().replace(/\/$/, '');
    localStorage.setItem('optivision_api_url', clean.endsWith('/api') ? clean : `${clean}/api`);
    localStorage.setItem('optivision_api_mode', 'remote');
  }
}

initApiFromUrl();

export function getApiMode(): ApiMode {
  const saved = localStorage.getItem('optivision_api_mode');
  if (saved === 'remote' || saved === 'browser') return saved;
  if (import.meta.env.VITE_API_BASE_URL && /^https?:\/\//i.test(import.meta.env.VITE_API_BASE_URL)) {
    return 'remote';
  }
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('github.io')) {
    return 'browser';
  }
  return 'remote';
}

export function getRemoteApiUrl(): string {
  return localStorage.getItem('optivision_api_url') || DEFAULT_API_BASE;
}

export function setServerConfig(mode: ApiMode, remoteUrl?: string) {
  localStorage.setItem('optivision_api_mode', mode);
  if (remoteUrl !== undefined) {
    const trimmed = remoteUrl.trim().replace(/\/$/, '');
    const normalized = trimmed && /^https?:\/\//i.test(trimmed) && !trimmed.endsWith('/api') ? `${trimmed}/api` : trimmed;
    localStorage.setItem('optivision_api_url', normalized || DEFAULT_API_BASE);
  }
}

export async function testRemoteHealth(remoteUrl: string): Promise<{ status: string; service: string; timezone: string }> {
  const trimmed = remoteUrl.trim().replace(/\/$/, '');
  const base = trimmed && /^https?:\/\//i.test(trimmed) && !trimmed.endsWith('/api') ? `${trimmed}/api` : trimmed || DEFAULT_API_BASE;
  const resp = await fetch(`${base}/health`);
  if (!resp.ok) throw new ApiError(`Health check failed (HTTP ${resp.status})`, resp.status);
  return resp.json();
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  return localStorage.getItem('optivision_token');
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem('optivision_token', token);
  else localStorage.removeItem('optivision_token');
}

export function getActiveStoreId(): string | null {
  return localStorage.getItem('optivision_store_id');
}

export function setActiveStoreId(id: string | null) {
  if (id) localStorage.setItem('optivision_store_id', id);
  else localStorage.removeItem('optivision_store_id');
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const mode = getApiMode();
  if (mode === 'browser') {
    const method = (init.method || 'GET').toUpperCase();
    let parsedBody: unknown = undefined;
    if (init.body instanceof FormData) {
      parsedBody = init.body;
    } else if (typeof init.body === 'string' && init.body) {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = {};
      }
    }
    try {
      return await handleLocalRequest<T>(path, method, parsedBody);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && path !== '/auth/login') {
        setToken(null);
        window.dispatchEvent(new Event('optivision:unauthorized'));
      }
      throw err;
    }
  }

  const base = getRemoteApiUrl().replace(/\/$/, '');
  const token = getToken();
  const storeId = getActiveStoreId();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (storeId) headers.set('X-Store-Id', storeId);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`${base}${path}`, { ...init, headers });
  if (resp.status === 401 && path !== '/auth/login') {
    setToken(null);
    window.dispatchEvent(new Event('optivision:unauthorized'));
  }

  if (!resp.ok) {
    let msg = `Request failed (${resp.status})`;
    try {
      const err = await resp.json();
      if (typeof err.detail === 'string') msg = err.detail;
      else if (Array.isArray(err.detail)) msg = err.detail.map((d: { msg?: string }) => d.msg).join('; ');
    } catch {
      // ignore parse errors
    }
    throw new ApiError(msg, resp.status);
  }
  if (resp.status === 204) return undefined as T;
  return resp.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body ?? {}) }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  async downloadBlob(path: string, filename: string) {
    if (getApiMode() === 'browser') {
      const { blob, filename: localName } = generateLocalDownloadBlob(path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename || localName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return;
    }

    const base = getRemoteApiUrl().replace(/\/$/, '');
    const token = getToken();
    const storeId = getActiveStoreId();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (storeId) headers['X-Store-Id'] = storeId;
    const resp = await fetch(`${base}${path}`, { headers });
    if (!resp.ok) throw new ApiError(`Download failed (${resp.status})`, resp.status);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  get baseUrl() {
    return getRemoteApiUrl().replace(/\/$/, '');
  },
};
