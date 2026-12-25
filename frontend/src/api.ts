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
      const response = await performFetch(`${API}/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });
      if (response.status === 400 || response.status === 401) {
        clearSession();
        return null;
      }
      if (!response.ok) {
        const rawText = await response.text().catch(() => '');
        throw new Error(formatApiError(response.status, rawText, null));
      }
      const data = await response.json().catch(() => ({})) as { access?: string; refresh?: string };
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

async function performFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (reason) {
    if (reason instanceof TypeError) {
      throw new Error('Unable to reach the backend server. Please check that the server is running and try again.');
    }
    throw reason;
  }
}

export async function authorizedFetch(path: string, init?: RequestInit): Promise<Response> {
  const sentToken = getToken();
  const response = await performFetch(`${API}${path}`, withAuthorization(init, sentToken));
  if (
    response.status !== 401
    || path === '/token/refresh/'
    || path === '/auth/login/'
  ) return response;

  const latestToken = getToken();
  const refreshedToken = latestToken && latestToken !== sentToken
    ? latestToken
    : await refreshAccessToken();
  if (!refreshedToken) throw new SessionExpiredError();
  const retry = await performFetch(`${API}${path}`, withAuthorization(init, refreshedToken));
  if (retry.status === 401) {
    clearSession();
    throw new SessionExpiredError();
  }
  return retry;
}

function isHtmlLike(text: string): boolean {
  const sample = text.trim().slice(0, 200).toLowerCase();
  return (
    sample.startsWith('<')
    || sample.includes('<!doctype')
    || sample.includes('<html')
    || sample.includes('<body')
  );
}

function fallbackStatusMessage(status: number): string {
  if (status === 404) return 'Request failed (404): endpoint unavailable — please restart the backend server.';
  if (status === 401) return 'Session expired (401): please sign in again.';
  if (status === 403) return 'Access denied (403): your role does not have permission for this action.';
  if (status >= 500) return `Server error (${status}): backend service encountered an issue — please try again.`;
  return `Request failed (${status}): unexpected server response.`;
}

function formatApiError(status: number, rawText: string, parsedJson: unknown): string {
  if (parsedJson && typeof parsedJson === 'object') {
    const record = parsedJson as Record<string, unknown>;
    const candidate = record.error ?? record.detail ?? record.message;
    if (typeof candidate === 'string' && candidate.trim() && !isHtmlLike(candidate)) {
      return candidate.trim();
    }
  }
  const cleanText = String(rawText || '').trim();
  if (!cleanText || isHtmlLike(cleanText)) {
    return fallbackStatusMessage(status);
  }
  return cleanText;
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authorizedFetch(path, init);
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') || '';
  const rawText = await response.text();
  const trimmed = rawText.trim();
  let parsed: unknown = null;
  if (trimmed && (contentType.includes('application/json') || trimmed.startsWith('{') || trimmed.startsWith('['))) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
  }
  if (!response.ok) {
    throw new Error(formatApiError(response.status, rawText, parsed));
  }
  if (parsed !== null) return parsed as T;
  if (contentType.includes('application/json') || isHtmlLike(rawText)) {
    throw new Error(fallbackStatusMessage(response.status));
  }
  return rawText as unknown as T;
}

export async function requestBlob(path: string, init?: RequestInit): Promise<Blob> {
  const response = await authorizedFetch(path, init);
  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    const rawText = await response.text();
    const trimmed = rawText.trim();
    let parsed: unknown = null;
    if (trimmed && (contentType.includes('application/json') || trimmed.startsWith('{') || trimmed.startsWith('['))) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = null;
      }
    }
    throw new Error(formatApiError(response.status, rawText, parsed));
  }
  return response.blob();
}
