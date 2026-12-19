import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, ExternalLink, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { Item, Mark } from '../lib/api';

// PDF, tarayıcının kendi görüntüleyicisiyle sayfa içinde açılır. Görüntüleyicinin açık sayfasını
// okuyamadığımız için işaret eklerken sayfa numarasını sen yazarsın; işarete tıklayınca o sayfaya gidilir.
export default function PdfView({ item, onClose }: { item: Item; onClose: () => void }) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [page, setPage] = useState(1);
  const [shown, setShown] = useState({ page: 1, n: 0 });
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { api.marks(item.id).then(setMarks).catch(e => setErr(e instanceof Error ? e.message : String(e))); }, [item.id]);
  const go = (p: number) => { setPage(p); setShown(s => ({ page: p, n: s.n + 1 })); };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const m = await api.addMark(item.id, page, note.trim());
      setMarks(l => [...l, m].sort((a, b) => a.page - b.page)); setNote(''); setErr('');
    } catch (e2) { setErr(e2 instanceof Error ? e2.message : String(e2)); }
  };
  const del = async (m: Mark) => {
    try { await api.delMark(m.id); setMarks(l => l.filter(x => x.id !== m.id)); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <div className="pdfview">
      <div className="bar"><button onClick={onClose}><ArrowLeft size={16} /> Geri</button><b title={item.title}>{item.title}</b>
        {item.url && <a href={item.url} target="_blank" rel="noreferrer" aria-label="Yeni sekmede aç"><ExternalLink size={16} /></a>}</div>
      {item.url ? <iframe key={shown.n} title={item.title} src={`${item.url}#page=${shown.page}`} /> : <p className="err">Dosya adresi alınamadı.</p>}
      <div className="marks">
        <form onSubmit={add}>
          <input type="number" min={1} max={100000} value={page} aria-label="Sayfa" onChange={e => setPage(Math.max(1, Number(e.target.value) || 1))} />
          <input value={note} maxLength={200} placeholder="Kısa not (örn. önemli soru)" aria-label="İşaret notu" onChange={e => setNote(e.target.value)} />
          <button type="button" onClick={() => go(page)}>Git</button><button className="primary">İşaretle</button>
        </form>
        {err && <p className="err">{err}</p>}
        <ul>{marks.map(m => (
          <li key={m.id}><button onClick={() => go(m.page)}><b>s. {m.page}</b> {m.note && <span>— {m.note}</span>}</button>
            <button aria-label="İşareti sil" onClick={() => del(m)}><Trash2 size={14} /></button></li>))}</ul>
        {!marks.length && <p className="hint">Henüz sayfa işareti yok.</p>}
      </div>
    </div>
  );
}
