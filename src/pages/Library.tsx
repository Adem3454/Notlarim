import { useEffect, useState } from 'react';
import { ArrowDownUp, ExternalLink, Star, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import Note from '../components/Note';
import type { Group, Item } from '../lib/api';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (d?: string) => (d ? new Date(d).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const kinds = [['all', 'Tümü'], ['note', 'Notlar'], ['pdf', 'PDF'], ['image', 'Görseller'], ['file', 'Diğer']] as const;
const kindOf = (i: Item) => (['note', 'pdf', 'image'].includes(i.kind) ? i.kind : 'file');
const ocr: Record<string, string> = { pending: 'Metin okuma sırada', processing: 'Metin okunuyor', done: 'Metin okundu', failed: 'Metin okunamadı' };
const label: Record<string, string> = { note: 'Not', pdf: 'PDF', image: 'Görsel', file: 'Dosya' };

export function Detail({ item, onClose, onChanged }: { item: Item; onClose: () => void; onChanged: () => void }) {
  const [fav, setFav] = useState(!!item.is_favorite);
  const [ocrNote, setOcrNote] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const star = async () => {
    try { await api.patch(item.id, { isFavorite: !fav }); setFav(!fav); } catch (e) { setErr(msg(e)); }
  };
  const del = async () => {
    if (!confirm(`"${item.title}" silinsin mi? Bu işlem geri alınamaz.`)) return;
    try { await api.remove(item.id); onChanged(); } catch (e) { setErr('Silinemedi: ' + msg(e)); }
  };
  return (
    <div className="modal" onClick={onClose}>
      <article role="dialog" aria-label={item.title} onClick={e => e.stopPropagation()}>
        <header><h2>{item.title}</h2><button aria-label="Kapat" onClick={onClose}><X size={18} /></button></header>
        <div className="preview">
          {item.kind === 'image' && item.url ? <img src={item.url} alt={item.title} />
            : item.kind === 'audio' && item.url ? <audio controls src={item.url} /> : item.kind === 'note' ? <Note text={item.body ?? ''} /> : <div className="doc">{label[kindOf(item)]}</div>}
        </div>
        <p className="muted">{label[kindOf(item)]} · {when(item.created_at)}{item.size_bytes ? ` · ${Math.ceil(item.size_bytes / 1024)} KB` : ''}
          {item.kind === 'image' && item.ocr_status && ocr[item.ocr_status] ? ` · ${ocr[item.ocr_status]}` : ''}</p>
        {err && <p className="err">{err}</p>}
        {ocrNote && <p className="hint">{ocrNote}</p>}
        {item.ocr_status === 'failed' && <p className="err">Metin okunamadı{item.ocr_error ? ': ' + item.ocr_error : ''}</p>}
        <footer>
          <button onClick={star}><Star size={16} fill={fav ? 'currentColor' : 'none'} /> {fav ? 'Favoriden çıkar' : 'Favoriye ekle'}</button>
          {item.kind === 'image' && (item.ocr_status === 'failed' || item.ocr_status === 'pending') && (
            <button onClick={async () => { try { await api.ocrRetry(item.id); setOcrNote('Okuma başlatıldı; birkaç dakika sonra tekrar bak.'); } catch (e) { setErr(msg(e)); } }}>Metni yeniden oku</button>)}
          {item.url && <a href={item.url} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Aç</a>}
          <button className="danger" onClick={del}><Trash2 size={16} /> Sil</button>
        </footer>
      </article>
    </div>
  );
}

export default function Library({ title, favorite }: { title: string; favorite?: boolean }) {
  const [courses, setCourses] = useState<Group[]>([]);
  const [course, setCourse] = useState('');
  const [kind, setKind] = useState<(typeof kinds)[number][0]>('all');
  const [old, setOld] = useState(false);
  const [rows, setRows] = useState<Item[] | null>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<Item | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { api.groups(null).then(setCourses).catch(() => setCourses([])); }, []);
  useEffect(() => {
    let stale = false;
    api.query({ group: course || undefined, favorite, sort: old ? 'old' : undefined })
      .then(r => { if (!stale) { setRows(r); setErr(''); } })
      .catch(e => { if (!stale) { setRows([]); setErr(msg(e)); } });
    return () => { stale = true; };
  }, [course, old, favorite, tick]);
  const shown = (rows ?? []).filter(i => kind === 'all' || kindOf(i) === kind);
  const star = async (i: Item) => { try { await api.patch(i.id, { isFavorite: !i.is_favorite }); setTick(t => t + 1); } catch (e) { setErr(msg(e)); } };
  return (
    <>
      <h1 className="large">{title}</h1>
      <div className="chips tools">
        {kinds.map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l} ({(rows ?? []).filter(i => k === 'all' || kindOf(i) === k).length})</button>)}
        <select aria-label="Derse göre filtrele" value={course} onChange={e => setCourse(e.target.value)}>
          <option value="">Tüm dersler</option>
          {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button onClick={() => setOld(o => !o)}><ArrowDownUp size={14} /> {old ? 'En eski' : 'Son eklenen'}</button>
      </div>
      {err && <p className="err">{err}</p>}
      {rows && !shown.length && !err && <p className="hint">{favorite ? 'Henüz favori içerik yok. Bir içeriğin yıldızına dokunarak ekleyebilirsin.' : 'Bu görünümde içerik yok.'}</p>}
      {!rows && <p className="hint">Yükleniyor…</p>}
      <div className="grid">
        {shown.map(i => (
          <div key={i.id} className="card">
            <button className="thumb" onClick={() => setView(i)}>
              {i.kind === 'image' && i.url ? <img src={i.url} loading="lazy" alt={i.title} /> : <div className="doc">{i.kind === 'note' ? i.body : label[kindOf(i)]}</div>}
            </button>
            <div className="meta"><small>{i.title}</small>
              <button aria-label="Favori" className={i.is_favorite ? 'fav' : ''} onClick={() => star(i)}><Star size={15} fill={i.is_favorite ? 'currentColor' : 'none'} /></button></div>
            <small className="muted">{when(i.created_at)}</small>
          </div>
        ))}
      </div>
      {view && <Detail item={view} onClose={() => setView(null)} onChanged={() => { setView(null); setTick(t => t + 1); }} />}
    </>
  );
}
