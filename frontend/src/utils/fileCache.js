/**
 * Client-side ETag file cache to avoid re-downloading unchanged files
 * (especially valuable on mobile cellular connections).
 */
import { getAuthHeaders, API_BASE } from '../api';

const cache = new Map(); // key: `${session}::${path}` -> { etag, content, size }

export function clearFileCache() {
  cache.clear();
}

export function invalidateFileCache(session, path) {
  cache.delete(`${session || 'default'}::${path}`);
}

export async function readFileCached(path, session = 'default') {
  const key = `${session}::${path}`;
  const entry = cache.get(key);
  const headers = getAuthHeaders();
  if (entry?.etag) {
    headers['If-None-Match'] = entry.etag;
  }

  try {
    const res = await fetch(
      `${API_BASE}/api/files/read?path=${encodeURIComponent(path)}`,
      { method: 'GET', headers }
    );

    if (res.status === 304 && entry) {
      return {
        path,
        content: entry.content,
        size: entry.size,
        etag: entry.etag,
        cached: true,
      };
    }

    if (res.status === 401) {
      return { error: 'Unauthorized', status: 401 };
    }

    const data = await res.json();
    if (!res.ok) {
      return { error: data.detail || 'Failed to read file', status: res.status };
    }

    const etag = res.headers.get('ETag') || data.etag || '';
    if (etag) {
      cache.set(key, { etag, content: data.content, size: data.size });
    }
    return { ...data, cached: false };
  } catch (err) {
    return { error: err.message, status: 500 };
  }
}

