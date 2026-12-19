import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { api, authClient, configured } from './lib/api';
import type { Item } from './lib/api';
import Courses from './pages/Courses';
import { outbox } from './lib/outbox';
import Library from './pages/Library';
import Search from './pages/Search';
import HomePage from './pages/HomePage';
import SettingsPage, { applyTheme } from './pages/Settings';
import Shell, { usePage } from './Shell';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [state, setState] = useState<'loading' | 'out' | 'in' | 'offline'>('loading');
  const [waiting, setWaiting] = useState(0);
  const check = useCallback(async () => {
    try {
      const r = await authClient.getSession();
      setState(r.data?.session ? 'in' : 'out');
    } catch {
      // Ağ yoksa oturum doğrulanamaz: boş sayfa yerine açıklama göster.
      setState('offline');
      outbox.all().then(l => setWaiting(l.length));
    }
  }, []);
  useEffect(() => { if (configured) check(); }, [check]);
  useEffect(() => {
    if (state !== 'offline') return;
    const on = () => { setState('loading'); check(); };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [state, check]);

  if (!configured) {
    return <main className="login"><h1 className="large">Notera</h1><p className="err">Ayarlar eksik. .env dosyasını (yayında GitHub secret'larını) kontrol et.</p></main>;
  }
  if (state === 'loading') return null;
  if (state === 'offline') {
    return (
      <main className="login">
        <h1 className="large">Notera</h1>
        <p>Sunucuya ulaşılamıyor. İnternet bağlantını kontrol et.</p>
        {waiting > 0 && <p className="hint">Bu cihazda gönderilmeyi bekleyen {waiting} öğe var; bağlantı gelip uygulama açılınca gönderilecek.</p>}
        <button className="primary" onClick={() => { setState('loading'); check(); }}>Tekrar dene</button>
      </main>
    );
  }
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
  useEffect(() => { api.settings().then(r => applyTheme(r.theme)).catch(() => {}); }, []);
  return (
    <Shell page={page} query={query} onQuery={setQuery} onSignOut={onSignOut}>
      {page === 'ana' && <HomePage />}
      {page === 'arsiv' && <><Library key="a" title="Arşivim" /></>}
      {page === 'favoriler' && <><Library key="f" title="Favorilerim" favorite /></>}
      {page === 'arama' && <Search q={query} onPick={setQuery} />}
      {page === 'ayarlar' && <SettingsPage onSignOut={onSignOut} />}
      {page === 'dersler' && <Courses />}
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
