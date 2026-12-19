import { useEffect, useState } from 'react';
import { api, authClient } from '../lib/api';
import type { Settings } from '../lib/api';
import { StorageMeter } from '../Shell';

export const applyTheme = (t: string) => { document.documentElement.dataset.theme = t; };
const keys = [['Ctrl+V', 'Panodaki görsel veya dosyayı sohbete ekle'], ['Ctrl+K', 'Hızlı arama penceresini aç (Mac: Cmd+K)'], ['Alt+N', 'Yeni not yaz'], ['Esc', 'Açık pencereyi kapat']];

export default function SettingsPage({ onSignOut }: { onSignOut: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [user, setUser] = useState<{ name?: string; email?: string }>({});
  const [err, setErr] = useState('');
  useEffect(() => {
    api.settings().then(setS).catch(e => setErr(String(e.message ?? e)));
    authClient.getSession().then(r => setUser(r.data?.user ?? {}));
  }, []);
  const [scan, setScan] = useState('');
  // İyimser güncelleme: anahtar anında döner, kayıt başarısız olursa eski değere geri alınır.
  const save = async (b: { autoArchive?: boolean; theme?: string }) => {
    const before = s;
    if (s) { const next = { ...s, ...(b.autoArchive !== undefined && { auto_archive: b.autoArchive }), ...(b.theme && { theme: b.theme as Settings['theme'] }) }; setS(next); applyTheme(next.theme); }
    try { const r = await api.saveSettings(b); setS(r); applyTheme(r.theme); setErr(''); }
    catch (e) { setS(before); if (before) applyTheme(before.theme); setErr('Kaydedilemedi: ' + (e instanceof Error ? e.message : e)); }
  };
  return (
    <div className="settings">
      <h1 className="large">Ayarlar</h1>
      {err && <p className="err">{err}</p>}
      <section className="panel"><h2>Hesap Bilgileri</h2><p><b>{user.name}</b><br /><span className="muted">{user.email}</span></p></section>
      <section className="panel"><h2>Depolama</h2><StorageMeter page="ayarlar" /></section>
      {s && <>
        <section className="panel"><h2>Otomatik Kaydetme</h2>
          <label className="switch"><input type="checkbox" checked={s.auto_archive} onChange={e => save({ autoArchive: e.target.checked })} />
            Sohbete gönderilen içerikleri otomatik olarak arşive ekle</label>
          <p className="hint">Kapalıyken mesajlar yalnızca sohbette kalır; "Arşive ekle" ile arşive alırsın.</p></section>
        <section className="panel"><h2>Görünüm</h2>
          <select aria-label="Tema" value={s.theme} onChange={e => save({ theme: e.target.value })}>
            <option value="light">Açık</option><option value="dark">Koyu</option><option value="system">Sistemle aynı</option></select></section>
      </>}
      <section className="panel"><h2>Görsellerden Metin Okuma</h2>
        <button className="primary" onClick={async () => { try { const r = await api.ocrBackfill(); setScan(r.queued ? `${r.queued} görsel sıraya alındı. Bittiğinde tekrar basarak sıradakileri başlat.` : 'Sırada okunacak görsel yok.'); } catch (e) { setErr(String(e instanceof Error ? e.message : e)); } }}>Eski görselleri tara</button>
        {scan && <p className="hint">{scan}</p>}</section>
      <section className="panel"><h2>Klavye Kısayolları</h2>
        <ul className="rows">{keys.map(([k, d]) => <li key={k}><kbd>{k}</kbd><span>{d}</span></li>)}</ul></section>
      <button className="primary" onClick={onSignOut}>Çıkış Yap</button>
    </div>
  );
}
