export const API = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000/api';

const ACCESS_TOKEN_KEY = 'unitbiz_access';
const REFRESH_TOKEN_KEY = 'unitbiz_refresh';
const USER_KEY = 'unitbiz_user';
let refreshInFlight: Promise<string | null> | null = null;

const getToken = () => localStorage.getItem(ACCESS_TOKEN_KEY) || '';

export class SessionExpiredError extends Error {
  constructor() {
    super('');
    this.name = 'SessionExpiredError';
  }
}

function clearSession() {
  localStorage.removeItem(ACCESS_TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  window.dispatchEvent(new Event('unitbiz:session-expired'));
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = localStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refresh) {
    clearSession();
    return null;
  }
  if (!refreshInFlight) {
    const attempt = (async () => {
      const response = await fetch(`${API}/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });
      if (response.status === 400 || response.status === 401) {
        clearSession();
        return null;
      }
      if (!response.ok) throw new Error(`Session refresh failed (${response.status}).`);
      const data = await response.json() as { access?: string; refresh?: string };
      if (!data.access) {
        clearSession();
        return null;
      }
      localStorage.setItem(ACCESS_TOKEN_KEY, data.access);
      if (data.refresh) localStorage.setItem(REFRESH_TOKEN_KEY, data.refresh);
      return data.access;
    })();
    refreshInFlight = attempt.finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

function withAuthorization(init: RequestInit | undefined, token: string): RequestInit {
  const headers = new Headers(init?.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  else headers.delete('Authorization');
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return { ...init, headers };
}

export async function authorizedFetch(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${API}${path}`, withAuthorization(init, getToken()));
  if (
    response.status !== 401
    || path === '/token/refresh/'
    || path === '/auth/refresh/'
    || path === '/auth/login/'
  ) return response;

  const refreshedToken = await refreshAccessToken();
  if (!refreshedToken) throw new SessionExpiredError();
  const retry = await fetch(`${API}${path}`, withAuthorization(init, refreshedToken));
  if (retry.status === 401) {
    clearSession();
    throw new SessionExpiredError();
  }
  return retry;
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authorizedFetch(path, init);
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const message = typeof data === 'object' && data !== null
      ? 'error' in data ? String(data.error) : 'detail' in data ? String(data.detail) : `Request failed (${response.status})`
      : data || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data as T;
}

export async function requestBlob(path: string, init?: RequestInit): Promise<Blob> {
  const response = await authorizedFetch(path, init);
  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await response.json() : await response.text();
    const message = typeof data === 'object' && data !== null
      ? 'error' in data ? String(data.error) : 'detail' in data ? String(data.detail) : `Request failed (${response.status})`
      : data || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return response.blob();
}
