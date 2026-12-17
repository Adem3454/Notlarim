import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, authClient, configured } from './lib/api';
import type { Group, Item } from './lib/api';
import { prepareImage } from './lib/compressImage';
import Shell, { StorageMeter, usePage } from './Shell';

const byName = (a: Group, b: Group) => a.name.localeCompare(b.name, 'tr', { numeric: true });
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [state, setState] = useState<'loading' | 'out' | 'in'>('loading');
  const check = useCallback(async () => {
    const r = await authClient.getSession();
    setState(r.data?.session ? 'in' : 'out');
  }, []);
  useEffect(() => { if (configured) check(); }, [check]);

  if (!configured) {
    return <main className="login"><h1 className="large">Notera</h1><p className="err">Ayarlar eksik. .env dosyasını (yayında GitHub secret'larını) kontrol et.</p></main>;
  }
  if (state === 'loading') return null;
  return state === 'in'
    ? <Home onSignOut={async () => { await authClient.signOut(); setState('out'); }} />
    : <Login onDone={check} />;
}

function Login({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    if (mode === 'up' && password.length < 8) return setErr('Şifre en az 8 karakter olmalı.');
    try {
      const res = mode === 'up'
        ? await authClient.signUp.email({ name: email.split('@')[0] || 'Kullanıcı', email, password })
        : await authClient.signIn.email({ email, password });
      if (res.error) return setErr(res.error.message ?? 'İşlem başarısız');
      const s = await authClient.getSession();
      if (!s.data?.session) return setErr('İşlem tamamlandı ama oturum oluşmadı. E-posta doğrulaması gerekiyor olabilir.');
      onDone();
    } catch (e2) {
      setErr('Hata: ' + (e2 instanceof Error ? e2.message : String(e2)));
    }
  };
  return (
    <main className="login">
      <h1 className="large">Notera</h1>
      <form onSubmit={submit}>
        <div className="inset">
          <input type="email" placeholder="E-posta" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
          <input type="password" placeholder="Şifre" value={password} onChange={e => setPassword(e.target.value)} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} />
        </div>
        {mode === 'up' && <p className="hint">Şifre en az 8 karakter olmalı.</p>}
        {err && <p className="err">{err}</p>}
        <button className="primary" type="submit">{mode === 'up' ? 'Hesap oluştur' : 'Giriş yap'}</button>
      </form>
      <button className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'İlk kez mi? Hesap oluştur' : 'Hesabım var, giriş yap'}
      </button>
    </main>
  );
}

function Home({ onSignOut }: { onSignOut: () => void }) {
  const page = usePage();
  const [query, setQuery] = useState('');
  const [stack, setStack] = useState<Group[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(false);
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const req = useRef(0);
  const current = stack[stack.length - 1] ?? null;

  const go = (s: Group[]) => { setStack(s); setGroups([]); setItems([]); setAdding(false); setErr(''); setLoadErr(''); };

  // req sayacı: hızlı gezinmede eski isteğin cevabı yenisini ezmesin.
  const load = useCallback(async () => {
    const id = ++req.current;
    try {
      const g = await api.groups(current?.id ?? null);
      if (id !== req.current) return;
      setGroups(g.sort(byName));
      setLoadErr('');
      if (!current) { setItems([]); return; }
      const it = await api.items(current.id);
      if (id === req.current) setItems(it);
    } catch (e) {
      if (id === req.current) setLoadErr(msg(e));
    }
  }, [current]);
  useEffect(() => { load(); }, [load]);

  const addGroup = async (e: FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (name) {
      try { await api.addGroup(name, current?.id ?? null); } catch (e2) { return setErr(msg(e2)); }
    }
    setNewName('');
    setAdding(false);
    load();
  };

  const upload = useCallback(async (files: File[]) => {
    if (page !== 'dersler' || !current || !files.length) return;
    setBusy(true);
    setErr('');
    for (const f of files) {
      try {
        const file = await prepareImage(f, keep);
        const title = f.name === 'image.png' ? 'Ekran görüntüsü ' + new Date().toLocaleString('tr-TR') : f.name;
        await api.upload(current.id, file, title);
      } catch (e) {
        setErr(`${f.name}: ${msg(e)}`);
      }
    }
    setBusy(false);
    load();
  }, [page, current, keep, load]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => upload(Array.from(e.clipboardData?.files ?? []));
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [upload]);

  return (
    <Shell page={page} query={query} onQuery={setQuery} onSignOut={onSignOut} onDrop={upload}>
      {page === 'ana' && <><h1 className="large">Merhaba!</h1><h2>Son Eklenenler</h2><List limit={8} /></>}
      {page === 'arsiv' && <><h1 className="large">Arşivim</h1><List /></>}
      {page === 'favoriler' && <><h1 className="large">Favorilerim</h1><List favorite /></>}
      {page === 'arama' && <Results q={query} />}
      {page === 'ayarlar' && <><h1 className="large">Ayarlar</h1><StorageMeter page={page} /><button className="primary" onClick={onSignOut}>Çıkış Yap</button></>}
      {page === 'dersler' && (
        <>
          <header className="nav">
            <button className="back" onClick={() => go(stack.slice(0, -1))} hidden={!current}>
              {current ? `‹ ${stack[stack.length - 2]?.name ?? 'Dersler'}` : ''}
            </button>
            <button className="icon" onClick={() => setAdding(a => !a)} aria-label={current ? 'Grup ekle' : 'Ders ekle'}>＋</button>
          </header>
          <h1 className="large">{current?.name ?? 'Dersler'}</h1>
          {(loadErr || err) && <p className="err">{loadErr || err}</p>}
          {adding && (
            <form className="inset" onSubmit={addGroup}>
              <input autoFocus enterKeyHint="done" placeholder={current ? 'Grup adı' : 'Ders adı'} value={newName}
                onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === 'Escape' && setAdding(false)} />
            </form>
          )}
          {groups.length > 0 && (
            <ul className="inset">
              {groups.map(g => (
                <li key={g.id}><button className="row" onClick={() => go([...stack, g])}>{g.name}<span>›</span></button></li>
              ))}
            </ul>
          )}
          {current && (
            <>
              <label className="drop">
                {busy ? 'Yükleniyor…' : 'Dosya seç, sürükle veya Ctrl+V ile yapıştır'}
                <input type="file" multiple hidden onChange={e => { upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
              </label>
              <label className="keep"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /> Orijinal kalitede yükle</label>
              <Grid items={items} />
            </>
          )}
          {!current && groups.length === 0 && !adding && !err && !loadErr && <p className="hint">İlk dersini eklemek için ＋ dokun.</p>}
        </>
      )}
    </Shell>
  );
}

function Grid({ items }: { items: Item[] }) {
  return (
    <div className="grid">
      {items.map(i => {
        const body = (
          <>
            {i.kind === 'image' && i.url ? <img src={i.url} loading="lazy" alt={i.title} />
              : <div className="doc">{i.kind === 'note' ? i.body : i.kind === 'pdf' ? 'PDF' : 'Dosya'}</div>}
            <small>{i.title}</small>
          </>
        );
        return i.url
          ? <a key={i.id} href={i.url} target="_blank" rel="noreferrer" className="card">{body}</a>
          : <div key={i.id} className="card">{body}</div>;
      })}
    </div>
  );
}

function List({ favorite, limit }: { favorite?: boolean; limit?: number }) {
  const [rows, setRows] = useState<Item[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let stale = false;
    setRows(null); setErr('');
    api.list(favorite).then(r => !stale && setRows(r.slice(0, limit))).catch(e => !stale && setErr(msg(e)));
    return () => { stale = true; };
  }, [favorite, limit]);
  if (err) return <p className="err">{err}</p>;
  if (!rows) return <p className="hint">Yükleniyor…</p>;
  if (!rows.length) return <p className="hint">{favorite ? 'Henüz favori içerik yok.' : 'Henüz içerik yok. Dersler sayfasından ekleyebilirsin.'}</p>;
  return <Grid items={rows} />;
}

function Results({ q }: { q: string }) {
  const [rows, setRows] = useState<Item[]>([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    const term = q.trim();
    setErr('');
    if (term.length < 2) { setRows([]); return; }
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const r = await api.search(term);
        if (!stale) setRows(r);
      } catch (e) { if (!stale) { setRows([]); setErr(msg(e)); } }
    }, 300);
    return () => { stale = true; clearTimeout(t); };
  }, [q]);
  return (
    <>
      <h1 className="large">Arama</h1>
      {err && <p className="err">{err}</p>}
      {q.trim().length < 2 && <p className="hint">Üstteki alana en az iki harf yaz.</p>}
      <Grid items={rows} />
    </>
  );
}
