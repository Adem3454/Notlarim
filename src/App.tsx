import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, authClient, configured } from './lib/api';
import type { Group, Item } from './lib/api';
import { prepareImage } from './lib/compressImage';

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
    return <main className="login"><h1 className="large">Notlarım</h1><p className="err">Ayarlar eksik. .env dosyasını (yayında GitHub secret'larını) kontrol et.</p></main>;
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
      <h1 className="large">Notlarım</h1>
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
  const [tab, setTab] = useState<'notes' | 'search'>('notes');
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
    if (tab !== 'notes' || !current || !files.length) return;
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
  }, [tab, current, keep, load]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => upload(Array.from(e.clipboardData?.files ?? []));
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [upload]);

  return (
    <div className="app" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(Array.from(e.dataTransfer.files)); }}>
      {tab === 'search' ? <Search /> : (
        <>
          <header className="nav">
            <button className="back" onClick={() => (current ? go(stack.slice(0, -1)) : onSignOut())}>
              {current ? `‹ ${stack[stack.length - 2]?.name ?? 'Dersler'}` : 'Çıkış'}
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
      <nav className="tabbar">
        <button className={tab === 'notes' ? 'on' : ''} onClick={() => setTab('notes')}>Notlar</button>
        <button className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>Ara</button>
      </nav>
    </div>
  );
}

function Grid({ items }: { items: Item[] }) {
  return (
    <div className="grid">
      {items.map(i => (
        <a key={i.id} href={i.url} target="_blank" rel="noreferrer" className="card">
          {i.kind === 'image' ? <img src={i.url} loading="lazy" alt={i.title} /> : <div className="doc">{i.kind === 'pdf' ? 'PDF' : 'Dosya'}</div>}
          <small>{i.title}</small>
        </a>
      ))}
    </div>
  );
}

function Search() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Item[]>([]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRows([]); return; }
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const r = await api.search(term);
        if (!stale) setRows(r);
      } catch { if (!stale) setRows([]); }
    }, 300);
    return () => { stale = true; clearTimeout(t); };
  }, [q]);
  return (
    <>
      <h1 className="large">Ara</h1>
      <div className="inset"><input placeholder="Başlıkta ara" value={q} onChange={e => setQ(e.target.value)} /></div>
      <Grid items={rows} />
    </>
  );
}
