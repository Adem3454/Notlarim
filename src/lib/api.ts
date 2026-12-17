import { createAuthClient } from '@neondatabase/neon-js/auth';
import { fetchWithRetry } from './retry';

export type Group = { id: string; name: string; parent_id: string | null };
export type Item = { id: string; title: string; kind: string; path: string | null; url?: string | null; body?: string | null };

// Secret'a yapıştırırken kalan boşluk, satır sonu ve sondaki eğik çizgileri temizler.
const authUrl = (import.meta.env.VITE_NEON_AUTH_URL as string | undefined)?.trim();
const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '');

// Ayar eksikse uygulama boş ekran yerine uyarı gösterir.
export const configured = Boolean(authUrl && apiUrl);
export const authClient = createAuthClient(authUrl || 'https://missing.invalid');

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = await authClient.getSession();
  const token = session.data?.session?.token;
  if (!token) throw new Error('Oturum bulunamadı, tekrar giriş yap.');
  let res: Response;
  try {
    res = await fetchWithRetry(apiUrl + path, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
  } catch {
    throw new Error(`API'ye ulaşılamadı. Sayfa: ${location.origin} · API: ${apiUrl}. Adres yanlış olabilir ya da API bu sayfaya izin vermiyor (CORS).`);
  }
  if (!res.ok) throw new Error(`${res.status} ${path}: ${(await res.text()) || res.statusText}`);
  return res.json() as Promise<T>;
}

const json = { 'content-type': 'application/json' };

export const api = {
  groups: (parent: string | null) => call<Group[]>(`/groups${parent ? `?parent=${parent}` : ''}`),
  addGroup: (name: string, parentId: string | null) =>
    call<Group>('/groups', { method: 'POST', headers: json, body: JSON.stringify({ name, parentId }) }),
  items: (group: string) => call<Item[]>(`/items?group=${group}`),
  list: (favorite?: boolean) => call<Item[]>(`/items${favorite ? '?favorite=1' : ''}`),
  storage: () => call<{ used: number; quota: number }>('/storage'),
  search: (q: string) => call<Item[]>(`/search?q=${encodeURIComponent(q)}`),
  upload: (groupId: string, file: File, title: string) => {
    const form = new FormData();
    form.set('file', file);
    form.set('groupId', groupId);
    form.set('title', title);
    return call<Item>('/upload', { method: 'POST', body: form });
  },
};
