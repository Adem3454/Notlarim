// Gönderilemeyen not/dosyalar IndexedDB'de, taslaklar localStorage'da saklanır.
// Depolama kapalıysa (gizli sekme vb.) sessizce atlanır; uygulama bu durumda da çalışır.
export type Rec = { key: string; groupId: string; text?: string; file?: Blob; name?: string; type?: string; at: number };

const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('notera', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('outbox', { keyPath: 'key' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((res, rej) => {
      const r = f(db.transaction('outbox', mode).objectStore('outbox'));
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }).finally(() => db.close());
  } catch { return undefined; }
}
export const outbox = {
  put: (r: Rec) => run('readwrite', s => s.put(r)),
  del: (key: string) => run('readwrite', s => s.delete(key)),
  all: async () => ((await run<Rec[]>('readonly', s => s.getAll())) ?? []).sort((a, b) => a.at - b.at),
};

const dk = (course: string) => 'notera.draft.' + course;
export const getDraft = (course: string) => { try { return localStorage.getItem(dk(course)) ?? ''; } catch { return ''; } };
export const setDraft = (course: string, t: string) => { try { t ? localStorage.setItem(dk(course), t) : localStorage.removeItem(dk(course)); } catch { /* yok say */ } };
