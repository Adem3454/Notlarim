import { createAuthClient } from '@neondatabase/neon-js/auth';
import { fetchWithRetry } from './retry';

export type Group = { id: string; name: string; parent_id: string | null; item_count?: number };
export type Item = { id: string; title: string; kind: string; path: string | null; url?: string | null; body?: string | null;
  group_id?: string; mime_type?: string | null; is_favorite?: boolean; source?: string; archived?: boolean; created_at?: string; size_bytes?: number | null; ocr_status?: string; ocr_text?: string | null; ocr_error?: string | null };

// Secret'a yapıştırırken kalan boşluk, satır sonu ve sondaki eğik çizgileri temizler.
const authUrl = (import.meta.env.VITE_NEON_AUTH_URL as string | undefined)?.trim();
const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '');

// Ayar eksikse uygulama boş ekran yerine uyarı gösterir.
export type Session = { id: string; group_id: string; course: string; weekday: number; starts: string; ends: string; topic: string | null };
export type Plan = { id: string; title: string; due_at: string; done: boolean; course: string | null };
export type Settings = { auto_archive: boolean; theme: 'light' | 'dark' | 'system' };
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
  items: (group: string, chat = false) => call<Item[]>(`/items?group=${group}${chat ? '&chat=1' : ''}`),
  addNote: (groupId: string, body: string, clientId: string) =>
    call<Item>('/items', { method: 'POST', headers: json, body: JSON.stringify({ groupId, body, clientId, source: 'chat' }) }),
  patch: (id: string, b: { isFavorite?: boolean; archived?: boolean }) =>
    call<Item>(`/items/${id}`, { method: 'PATCH', headers: json, body: JSON.stringify(b) }),
  remove: (id: string) => call<{ ok: true }>(`/items/${id}`, { method: 'DELETE' }),
  query: (o: { group?: string; favorite?: boolean; sort?: 'old' }) =>
    call<Item[]>('/items?' + new URLSearchParams({ ...(o.group && { group: o.group }), ...(o.favorite && { favorite: '1' }), ...(o.sort && { sort: o.sort }) })),
  list: (favorite?: boolean) => call<Item[]>(`/items${favorite ? '?favorite=1' : ''}`),
  settings: () => call<Settings>('/settings'),
  saveSettings: (b: { autoArchive?: boolean; theme?: string }) => call<Settings>('/settings', { method: 'PUT', headers: json, body: JSON.stringify(b) }),
  schedule: () => call<Session[]>('/schedule'),
  addSession: (b: { groupId: string; weekday: number; starts: string; ends: string; topic?: string }) =>
    call<{ id: string }>('/schedule', { method: 'POST', headers: json, body: JSON.stringify(b) }),
  delSession: (id: string) => call<{ ok: true }>(`/schedule/${id}`, { method: 'DELETE' }),
  plans: () => call<Plan[]>('/plans'),
  addPlan: (b: { title: string; dueAt: string; groupId?: string }) => call<{ id: string }>('/plans', { method: 'POST', headers: json, body: JSON.stringify(b) }),
  donePlan: (id: string, done: boolean) => call<{ ok: true }>(`/plans/${id}`, { method: 'PATCH', headers: json, body: JSON.stringify({ done }) }),
  delPlan: (id: string) => call<{ ok: true }>(`/plans/${id}`, { method: 'DELETE' }),
  ocrRetry: (id: string) => call<{ ok: true }>(`/ocr/${id}`, { method: 'POST' }),
  ocrBackfill: () => call<{ queued: number }>('/ocr', { method: 'POST' }),
  storage: () => call<{ used: number; quota: number }>('/storage'),
  search: (q: string) => call<Item[]>(`/search?q=${encodeURIComponent(q)}`),
  upload: (groupId: string, file: File, title: string, clientId?: string) => {
    const form = new FormData();
    form.set('file', file);
    form.set('groupId', groupId);
    form.set('title', title);
    if (clientId) { form.set('clientId', clientId); form.set('source', 'chat'); }
    return call<Item>('/upload', { method: 'POST', body: form });
  },
};
