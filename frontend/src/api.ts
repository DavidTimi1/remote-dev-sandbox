// RemoteAI IDE Typed API & WebSocket Client

export const API_BASE = '';

export function getAuthToken(): string {
  const urlParams = new URLSearchParams(window.location.search);
  const paramToken = urlParams.get('token');
  if (paramToken) {
    localStorage.setItem('devbot_token', paramToken);
    return paramToken;
  }
  return localStorage.getItem('devbot_token') || '';
}

export function setAuthToken(token: string | null): void {
  if (token) {
    localStorage.setItem('devbot_token', token);
  } else {
    localStorage.removeItem('devbot_token');
  }
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (window.Telegram?.WebApp?.initData) {
    headers['x-telegram-init-data'] = window.Telegram.WebApp.initData;
  }

  const token = getAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    headers['x-devbot-token'] = token;
  }
  return headers;
}

export function buildWsUrl(wsPath: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  const params = new URLSearchParams();

  if (window.Telegram?.WebApp?.initData) {
    params.set('init_data', window.Telegram.WebApp.initData);
  }
  const token = getAuthToken();
  if (token) {
    params.set('token', token);
  }

  const qs = params.toString();
  return `${proto}//${host}${wsPath}${qs ? `?${qs}` : ''}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function apiCall<T = any>(
  endpoint: string,
  method = 'GET',
  body: unknown = null
): Promise<T & { error?: string; status?: number }> {
  try {
    const headers = getAuthHeaders();
    const options: RequestInit = { method, headers };
    if (body !== null && body !== undefined) {
      options.body = JSON.stringify(body);
    }

    const res = await fetch(`${API_BASE}${endpoint}`, options);
    if (res.status === 401) {
      return { error: 'Unauthorized', status: 401 } as T & { error: string; status: number };
    }
    const data = await res.json();
    if (!res.ok && !data.error) {
      return { error: data.detail || `HTTP ${res.status}`, status: res.status } as T & {
        error: string;
        status: number;
      };
    }
    return data;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`API Error on ${endpoint}:`, err);
    return { error: message, status: 500 } as T & { error: string; status: number };
  }
}

