const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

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
  const token = getToken();
  const storeId = getActiveStoreId();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (storeId) headers.set('X-Store-Id', storeId);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resp = await fetch(`${API_BASE}${path}`, { ...init, headers });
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
    const token = getToken();
    const storeId = getActiveStoreId();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (storeId) headers['X-Store-Id'] = storeId;
    const resp = await fetch(`${API_BASE}${path}`, { headers });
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
  baseUrl: API_BASE,
};
