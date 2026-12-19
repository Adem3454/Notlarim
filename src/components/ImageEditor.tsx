import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Crop, Highlighter, MoveUpRight, Undo2 } from 'lucide-react';

type Pt = { x: number; y: number };
type Op = { t: 'arrow'; a: Pt; b: Pt } | { t: 'hl'; pts: Pt[] };
type Rect = { a: Pt; b: Pt };
type Tool = 'crop' | 'arrow' | 'hl';

function paint(x: CanvasRenderingContext2D, ops: Op[], w: number) {
  x.lineCap = 'round'; x.lineJoin = 'round';
  for (const o of ops) {
    if (o.t === 'hl') {
      x.strokeStyle = 'rgba(255,225,0,.4)'; x.lineWidth = Math.max(14, w / 40); x.beginPath();
      o.pts.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.stroke();
    } else {
      const lw = Math.max(4, w / 200), ang = Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x), h = lw * 4.5;
      x.strokeStyle = x.fillStyle = '#e5334b'; x.lineWidth = lw;
      x.beginPath(); x.moveTo(o.a.x, o.a.y); x.lineTo(o.b.x - Math.cos(ang) * h * 0.6, o.b.y - Math.sin(ang) * h * 0.6); x.stroke();
      x.beginPath(); x.moveTo(o.b.x, o.b.y);
      x.lineTo(o.b.x - h * Math.cos(ang - 0.45), o.b.y - h * Math.sin(ang - 0.45));
      x.lineTo(o.b.x - h * Math.cos(ang + 0.45), o.b.y - h * Math.sin(ang + 0.45)); x.closePath(); x.fill();
    }
  }
}
const norm = (r: Rect) => ({ x: Math.min(r.a.x, r.b.x), y: Math.min(r.a.y, r.b.y), w: Math.abs(r.a.x - r.b.x), h: Math.abs(r.a.y - r.b.y) });

export default function ImageEditor({ file, onDone, onCancel }: { file: File; onDone: (f: File) => void; onCancel: () => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<Tool>('arrow');
  const [ops, setOps] = useState<Op[]>([]);
  const [crop, setCrop] = useState<Rect | null>(null);
  const [draft, setDraft] = useState<Op | (Rect & { t: 'crop' }) | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const u = URL.createObjectURL(file); const i = new Image(); i.onload = () => setImg(i); i.src = u;
    return () => URL.revokeObjectURL(u);
  }, [file]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onCancel());
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onCancel]);
  useEffect(() => {
    const c = cv.current; if (!img || !c) return;
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d')!; x.drawImage(img, 0, 0);
    paint(x, draft && draft.t !== 'crop' ? [...ops, draft] : ops, c.width);
    const r = draft?.t === 'crop' ? draft : crop;
    if (r) {
      const n = norm(r); x.fillStyle = 'rgba(0,0,0,.45)';
      x.fillRect(0, 0, c.width, n.y); x.fillRect(0, n.y + n.h, c.width, c.height); x.fillRect(0, n.y, n.x, n.h); x.fillRect(n.x + n.w, n.y, c.width, n.h);
      x.strokeStyle = '#fff'; x.lineWidth = Math.max(2, c.width / 400); x.strokeRect(n.x, n.y, n.w, n.h);
    }
  }, [img, ops, draft, crop]);

  const at = (e: PointerEvent): Pt => { const c = cv.current!, r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height }; };
  const down = (e: PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId); const p = at(e);
    setDraft(tool === 'arrow' ? { t: 'arrow', a: p, b: p } : tool === 'hl' ? { t: 'hl', pts: [p] } : { t: 'crop', a: p, b: p });
  };
  const move = (e: PointerEvent) => {
    if (!draft) return; const p = at(e);
    setDraft(d => (!d ? d : d.t === 'arrow' ? { ...d, b: p } : d.t === 'hl' ? { ...d, pts: [...d.pts, p] } : { ...d, b: p }));
  };
  const up = () => {
    const d = draft; setDraft(null); if (!d) return;
    if (d.t === 'crop') { const n = norm(d); if (n.w > 10 && n.h > 10) setCrop({ a: d.a, b: d.b }); }
    else if (d.t === 'arrow' ? Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) > 8 : d.pts.length > 1) setOps(o => [...o, d]);
  };
  const apply = () => {
    if (!img) return;
    const full = document.createElement('canvas'); full.width = img.naturalWidth; full.height = img.naturalHeight;
    const x = full.getContext('2d')!; x.drawImage(img, 0, 0); paint(x, ops, full.width);
    let out = full;
    if (crop) {
      const n = norm(crop); out = document.createElement('canvas'); out.width = Math.round(n.w); out.height = Math.round(n.h);
      out.getContext('2d')!.drawImage(full, n.x, n.y, n.w, n.h, 0, 0, out.width, out.height);
    }
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    out.toBlob(b => b && onDone(new File([b], file.name, { type })), type, 0.92);
  };
  const tools: [Tool, string, typeof Crop][] = [['arrow', 'Ok', MoveUpRight], ['hl', 'Fosforlu', Highlighter], ['crop', 'Kırp', Crop]];
  return (
    <div className="modal" onClick={onCancel}>
      <article role="dialog" aria-label="Görsel düzenle" className="editor" onClick={e => e.stopPropagation()}>
        <div className="chips">
          {tools.map(([k, l, I]) => <button key={k} className={tool === k ? 'on' : ''} aria-label={l} onClick={() => setTool(k)}><I size={14} /> {l}</button>)}
          <button aria-label="Geri al" disabled={!ops.length && !crop} onClick={() => (ops.length ? setOps(o => o.slice(0, -1)) : setCrop(null))}><Undo2 size={14} /> Geri al</button>
        </div>
        <canvas ref={cv} aria-label="Düzenleme alanı" onPointerDown={down} onPointerMove={move} onPointerUp={up} />
        <footer><button className="primary" onClick={apply}>Uygula</button><button onClick={onCancel}>Vazgeç</button></footer>
      </article>
    </div>
  );
}
