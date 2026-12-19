import { useEffect, useState } from 'react';
import { Clock, FileText, Image as Img, Lightbulb, StickyNote } from 'lucide-react';
import { api } from '../lib/api';
import type { Item } from '../lib/api';
import { Detail } from './Library';

const KEY = 'notera.recent';
const from = 'İIıŞşĞğÜüÖöÇç', to = 'iiissgguuoocc';
const fold = (t: string) => t.replace(/[İIıŞşĞğÜüÖöÇç]/g, c => to[from.indexOf(c)]).toLowerCase();
const tabs = [['all', 'Tüm Sonuçlar'], ['note', 'Notlar'], ['pdf', 'PDF'], ['image', 'Görseller']] as const;
const recent = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

export function snippet(i: Item, q: string) {
  for (const t of [i.body, i.ocr_text]) {
    const at = t ? fold(t).indexOf(fold(q)) : -1;
    if (t && at >= 0) return (at > 40 ? '…' : '') + t.slice(Math.max(0, at - 40), at + q.length + 80).replace(/\s+/g, ' ');
  }
  return '';
}

export default function Search({ q, onPick }: { q: string; onPick: (q: string) => void }) {
  const [rows, setRows] = useState<Item[]>([]);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<(typeof tabs)[number][0]>('all');
  const [view, setView] = useState<Item | null>(null);
  const [last, setLast] = useState(recent);
  const term = q.trim();
  useEffect(() => {
    setErr('');
    if (term.length < 2) { setRows([]); return; }
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const r = await api.search(term);
        if (stale) return;
        setRows(r);
        const next = [term, ...recent().filter(x => x !== term)].slice(0, 6);
        try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* depolama kapalı olabilir */ }
        setLast(next);
      } catch (e) { if (!stale) { setRows([]); setErr(e instanceof Error ? e.message : String(e)); } }
    }, 400);
    return () => { stale = true; clearTimeout(t); };
  }, [term]);
  const shown = rows.filter(i => tab === 'all' || i.kind === tab);
  return (
    <div className="searchpage">
      <div>
        <div className="chips">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} ({rows.filter(i => k === 'all' || i.kind === k).length})</button>)}</div>
        {err && <p className="err">{err}</p>}
        {term.length < 2 && <p className="hint">Üstteki alana en az iki harf yaz.</p>}
        {term.length >= 2 && !err && !shown.length && <p className="hint">"{term}" için sonuç yok. Fotoğraflardaki metin okunduktan sonra aranabilir hale gelir.</p>}
        <ul className="results">{shown.map(i => (
          <li key={i.id}><button onClick={() => setView(i)}>
            {i.kind === 'image' && i.url ? <img src={i.url} alt="" loading="lazy" /> : <span className="ico">{i.kind === 'note' ? <StickyNote /> : i.kind === 'image' ? <Img /> : <FileText />}</span>}
            <span><b>{i.title}</b><small>{snippet(i, term)}</small></span></button></li>))}</ul>
      </div>
      <aside className="tips panel">
        <h2><Lightbulb size={16} /> Arama İpucu</h2><p className="hint">Aradığın şeyi ne kadar spesifik yazarsan o kadar iyi sonuç alırsın.</p>
        <h2><Clock size={16} /> Son Aramalar</h2>
        {last.length ? <ul>{last.map(x => <li key={x}><button onClick={() => onPick(x)}>{x}</button></li>)}</ul> : <p className="hint">Henüz arama yok.</p>}
      </aside>
      {view && <Detail item={view} onClose={() => setView(null)} onChanged={() => { setView(null); setRows(r => r.filter(x => x.id !== view.id)); }} />}
    </div>
  );
}
