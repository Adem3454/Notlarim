import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { FileText, Image as Img, Search, StickyNote } from 'lucide-react';
import { api } from './lib/api';
import type { Item } from './lib/api';
import { openItem } from './lib/nav';
import { snippet } from './pages/Search';

export default function Palette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Item[]>([]);
  const [at, setAt] = useState(0);
  const [err, setErr] = useState('');
  const term = q.trim();
  useEffect(() => {
    setErr('');
    if (term.length < 2) { setRows([]); return; }
    let stale = false;
    const t = setTimeout(() => {
      api.search(term).then(r => { if (!stale) { setRows(r.slice(0, 12)); setAt(0); } })
        .catch(e => { if (!stale) { setRows([]); setErr(e instanceof Error ? e.message : String(e)); } });
    }, 200);
    return () => { stale = true; clearTimeout(t); };
  }, [term]);
  const pick = (i?: Item) => { if (!i) return; onClose(); openItem(i); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(a => Math.min(a + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(rows[at]); }
  };
  return (
    <div className="modal palette-wrap" onClick={onClose}>
      <div className="palette" role="dialog" aria-label="Hızlı arama" onClick={e => e.stopPropagation()}>
        <div className="pinput"><Search size={16} />
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} onKeyDown={key} placeholder="Notlarda, PDF adlarında, görsellerdeki metinde ara…" aria-label="Hızlı arama" /></div>
        {err && <p className="err">{err}</p>}
        {term.length < 2 && <p className="hint">En az iki harf yaz. ↑↓ ile seç, Enter ile aç, Esc ile kapat.</p>}
        {term.length >= 2 && !err && !rows.length && <p className="hint">Sonuç yok.</p>}
        <ul role="listbox">{rows.map((i, n) => (
          <li key={i.id} role="option" aria-selected={n === at} className={n === at ? 'on' : ''} onMouseEnter={() => setAt(n)} onClick={() => pick(i)}>
            {i.kind === 'note' ? <StickyNote size={16} /> : i.kind === 'image' ? <Img size={16} /> : <FileText size={16} />}
            <span><b>{i.title}</b><small>{snippet(i, term)}</small></span></li>))}</ul>
      </div>
    </div>
  );
}
