import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, Camera, Check, Pencil, X, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, FileText, GraduationCap, Paperclip, Plus, Search, Send, Star, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { Group, Item, Status } from '../lib/api';
import { prepareImage } from '../lib/compressImage';
import { getDraft, outbox, setDraft } from '../lib/outbox';
import { Detail } from './Library';
import Note from '../components/Note';
import ImageEditor from '../components/ImageEditor';
import PdfView from '../components/PdfView';
import Voice from '../components/Voice';
import { takePending } from '../lib/nav';

const MAX_BYTES = 50 * 1024 * 1024;
type Out = { key: string; groupId: string; text?: string; file?: File; preview?: string; status: 'sending' | 'queued' | 'failed'; error?: string };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const hm = (d?: string) => (d ? new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '');
const day = (d?: string) => (d ? new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '');
export const NEXT: Record<Status, Status> = { todo: 'review', review: 'done', done: 'todo' };
export const STATUS_LABEL: Record<Status, string> = { todo: 'Çalışılacak', review: 'Tekrar Edilecek', done: 'Tamam' };
const tabs = [['all', 'Tümü'], ['note', 'Notlar'], ['image', 'Görseller'], ['pdf', 'PDF'], ['file', 'Diğer']] as const;

export default function Courses() {
  const [courses, setCourses] = useState<Group[]>([]);
  const [courseId, setCourseId] = useState('');
  const [topics, setTopics] = useState<Group[]>([]);
  const [topic, setTopic] = useState<Group | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [chat, setChat] = useState<Item[]>([]);
  const [out, setOut] = useState<Out[]>([]);
  const [tab, setTab] = useState<(typeof tabs)[number][0]>('all');
  const [adding, setAdding] = useState<'course' | 'topic' | null>(null);
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [keep, setKeep] = useState(false);
  const [find, setFind] = useState<string | null>(null);
  const [toast, setToast] = useState<{ t: string; err?: boolean } | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [view, setView] = useState<Item | null>(null);
  const [panels, setPanels] = useState<{ l: boolean; r: boolean }>(() => { try { return JSON.parse(localStorage.getItem('notera.panels') ?? '') ?? { l: false, r: false }; } catch { return { l: false, r: false }; } });
  const [drag, setDrag] = useState(false);
  const [pdf, setPdf] = useState<Item | null>(null);
  const [mtab, setMtab] = useState<'list' | 'items' | 'chat'>('chat');
  const cam = useRef<HTMLInputElement>(null);
  const [staged, setStaged] = useState<{ id: string; file: File; preview: string }[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const seq = useRef<Promise<void>>(Promise.resolve());
  const toggle = (k: 'l' | 'r') => setPanels(p => { const n = { ...p, [k]: !p[k] }; try { localStorage.setItem('notera.panels', JSON.stringify(n)); } catch { /* yok say */ } return n; });
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  // Ders, liste sayıları güncellendikçe tazelenir; yeniden yükleme yalnızca kimliğe bağlıdır.
  const course = courses.find(c => c.id === courseId) ?? null;
  const target = topic ?? course;
  const topicId = topic?.id;
  const live = useRef({ course, topics, topic, chat });
  live.current = { course, topics, topic, chat };
  const say = (t: string, err = false) => { setToast({ t, err }); setTimeout(() => setToast(null), err ? 6000 : 2500); };

  const loadCourses = useCallback(async () => {
    try { setCourses(await api.groups(null)); setLoadErr(''); } catch (e) { setLoadErr(msg(e)); }
  }, []);
  useEffect(() => { loadCourses(); }, [loadCourses]);
  useEffect(() => { if (!course && courses.length) setCourseId(courses[0].id); }, [courses, course]);
  useEffect(() => { if (courses.length === 0 && !loadErr) setMtab('list'); else setMtab(m => (m === 'list' && courses.length ? 'chat' : m)); }, [courses.length, loadErr]);

  const reload = useCallback(async () => {
    if (!courseId) return;
    try {
      const [t, i, c] = await Promise.all([api.groups(courseId), api.items(topicId || courseId), api.items(courseId, true)]);
      setTopics(t); setItems(i); setChat(c); setLoadErr('');
    } catch (e) { setLoadErr(msg(e)); }
    loadCourses();
  }, [courseId, topicId, loadCourses]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat, out]);

  const run = useCallback(async (o: Out, groupId: string) => {
    outbox.put({ key: o.key, groupId, text: o.text, file: o.file, name: o.file?.name, type: o.file?.type, at: Date.now() });
    if (!navigator.onLine) { setOut(l => l.some(x => x.key === o.key) ? l.map(x => (x.key === o.key ? { ...o, status: 'queued' } : x)) : [...l, { ...o, status: 'queued' }]); return; }
    setOut(l => l.some(x => x.key === o.key) ? l.map(x => (x.key === o.key ? { ...o, status: 'sending' } : x)) : [...l, o]);
    try {
      const saved = o.file
        ? await api.upload(groupId, await prepareImage(o.file, keep), o.file.name === 'image.png' ? 'Ekran görüntüsü ' + new Date().toLocaleString('tr-TR') : o.file.name, o.key)
        : await api.addNote(groupId, o.text!, o.key);
      // Listeyi yeniden çekmek yerine dönen kaydı mevcut state'e ekle.
      const v = live.current, g = saved.group_id;
      const fresh = !v.chat.some(x => x.id === saved.id);
      if (fresh && (g === v.course?.id || v.topics.some(t => t.id === g))) setChat(c => [saved, ...c]);
      if (fresh && saved.archived && (v.topic ? g === v.topic.id : g === v.course?.id || v.topics.some(t => t.id === g))) setItems(i => [saved, ...i]);
      if (fresh && saved.archived) setCourses(cs => cs.map(c => (c.id === v.course?.id ? { ...c, item_count: (c.item_count ?? 0) + 1 } : c)));
      if (o.preview) URL.revokeObjectURL(o.preview);
      outbox.del(o.key);
      setOut(l => l.filter(x => x.key !== o.key));
      say('Kaydedildi');
    } catch (e) {
      const offline = !navigator.onLine;
      setOut(l => l.map(x => (x.key === o.key ? { ...x, status: offline ? 'queued' : 'failed', error: msg(e) } : x)));
      if (!offline) say('Kaydedilemedi: ' + msg(e), true);
    }
  }, [keep]);

  const send = useCallback((files: File[], body?: string) => {
    if (!target) return say('Önce bir ders seç.', true);
    files = files.filter(f => f.size <= MAX_BYTES || (say(`"${f.name}" 50 MB sınırını aşıyor, eklenmedi.`, true), false));
    // Dosyalar sırayla yüklenir; hepsi hemen balon/kart olarak görünür, her biri kuyrukta kalıcı saklanır.
    for (const file of files) {
      const o: Out = { key: crypto.randomUUID(), groupId: target.id, file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined, status: 'sending' };
      setOut(l => [...l, o]);
      outbox.put({ key: o.key, groupId: target.id, file, name: file.name, type: file.type, at: Date.now() });
      seq.current = seq.current.then(() => run(o, target.id));
    }
    if (body?.trim()) run({ key: crypto.randomUUID(), groupId: target.id, text: body.trim(), status: 'sending' }, target.id);
  }, [target, run]);

  // Yapıştırılan/seçilen görseller tepsiye girer (isteğe bağlı düzenleme, Enter ile gönderim); diğer dosyalar doğrudan gider.
  const intake = useCallback((files: File[]) => {
    const imgs = files.filter(f => f.type.startsWith('image/'));
    if (imgs.length) { setStaged(l => [...l, ...imgs.map(file => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) }))]); box.current?.focus(); }
    const rest = files.filter(f => !f.type.startsWith('image/'));
    if (rest.length) send(rest);
  }, [send]);
  const unstage = (id: string) => setStaged(l => { l.filter(x => x.id === id).forEach(x => URL.revokeObjectURL(x.preview)); return l.filter(x => x.id !== id); });

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) { e.preventDefault(); intake(files); }
    };
    const key = (e: KeyboardEvent) => { if (e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); box.current?.focus(); } };
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('paste', paste); window.removeEventListener('keydown', key); };
  }, [intake]);

  const [online, setOnline] = useState(navigator.onLine);
  const [auto, setAuto] = useState(true);
  const outRef = useRef(out); outRef.current = out;
  useEffect(() => { api.settings().then(r => setAuto(r.auto_archive)).catch(() => {}); }, []);
  // Önceki oturumdan kalan gönderilmemiş öğeleri geri yükle ve bağlantı varsa gönder.
  useEffect(() => {
    outbox.all().then(recs => {
      const back = recs.filter(r => !outRef.current.some(x => x.key === r.key)).map(r => {
        const file = r.file ? new File([r.file], r.name ?? 'dosya', { type: r.type }) : undefined;
        return { key: r.key, groupId: r.groupId, text: r.text, file, preview: file?.type.startsWith('image/') ? URL.createObjectURL(file) : undefined, status: 'queued' as const };
      });
      if (!back.length) return;
      setOut(l => [...l, ...back]);
      if (navigator.onLine) back.forEach(o => run(o, o.groupId));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const on = () => { setOnline(true); outRef.current.filter(o => o.status === 'queued').forEach(o => run(o, o.groupId)); };
    const off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [run]);
  const mine = out.filter(o => o.groupId === course?.id || topics.some(t => t.id === o.groupId));
  const outKind = (o: Out) => (o.file ? (o.file.type.startsWith('image/') ? 'image' : o.file.type === 'application/pdf' ? 'pdf' : 'file') : 'note');
  const ghosts = auto ? mine.filter(o => (!topic || o.groupId === topic.id) && (tab === 'all' || tab === outKind(o))) : [];
  const openPending = useCallback(async () => {
    const tgt = takePending();
    if (!tgt) return;
    const it = tgt.item;
    try {
      const loc = await api.locate(tgt.groupId);
      setCourseId(loc.courseId);
      setTopic(loc.topicId ? (await api.groups(loc.courseId)).find(t => t.id === loc.topicId) ?? null : null);
      setMtab('items');
      if (it?.kind === 'pdf') setPdf(it); else if (it) setView(it);
    } catch (e) { say(msg(e), true); }
  }, []);
  useEffect(() => { openPending(); window.addEventListener('notera:open', openPending); return () => window.removeEventListener('notera:open', openPending); }, [openPending]);
  useEffect(() => {
    const files = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const over = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setDrag(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setDrag(false); };
    const drop = (e: DragEvent) => { if (files(e)) e.preventDefault(); setDrag(false); };
    window.addEventListener('dragover', over); window.addEventListener('dragleave', leave); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); };
  }, []);
  const dropFiles = (e: React.DragEvent) => { e.preventDefault(); setDrag(false); send(Array.from(e.dataTransfer.files)); };
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() && !staged.length) return;
    send(staged.map(x => x.file), text); staged.forEach(x => URL.revokeObjectURL(x.preview)); setStaged([]); setText(''); setDraft(courseId, '');
  };
  const edit = (t: string) => { setText(t); setDraft(courseId, t); };
  useEffect(() => { setText(getDraft(courseId)); }, [courseId]);
  const addGroup = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (n) try { await api.addGroup(n, adding === 'topic' ? course!.id : null); } catch (e2) { say(msg(e2), true); }
    setName(''); setAdding(null); adding === 'topic' ? reload() : loadCourses();
  };
  const cycle = async (t: Group) => {
    const prev = t.status ?? 'todo', next = NEXT[prev];
    const set = (st: Status) => { setTopics(l => l.map(x => (x.id === t.id ? { ...x, status: st } : x))); setTopic(c => (c?.id === t.id ? { ...c, status: st } : c)); };
    set(next);
    try { await api.setStatus(t.id, next); } catch (e) { set(prev); say('Durum kaydedilemedi: ' + msg(e), true); }
  };
  const star = async (i: Item) => { try { await api.patch(i.id, { isFavorite: !i.is_favorite }); reload(); } catch (e) { say(msg(e), true); } };
  const del = async (i: Item) => {
    if (!confirm(`"${i.title}" silinsin mi? Bu işlem geri alınamaz.`)) return;
    try { await api.remove(i.id); say('Silindi'); reload(); } catch (e) { say('Silinemedi: ' + msg(e), true); }
  };
  const archive = async (i: Item) => { try { await api.patch(i.id, { archived: true }); say('Arşive eklendi'); reload(); } catch (e) { say(msg(e), true); } };

  const shown = items.filter(i => tab === 'all' || i.kind === tab || (tab === 'file' && i.kind !== 'note' && i.kind !== 'image' && i.kind !== 'pdf'));
  const q = find?.toLocaleLowerCase('tr') ?? '';
  const msgs = chat.slice().reverse().filter(m => !q || (m.title + ' ' + (m.body ?? '')).toLocaleLowerCase('tr').includes(q));

  return (
    <div className={`cols${panels.l ? ' l-off' : ''}${panels.r ? ' r-off' : ''}${drag ? ' drag' : ''} m-${mtab}`}>
      <div className="mtabs" role="tablist">{([['list', 'Dersler'], ['items', 'İçerik'], ['chat', 'Notlarım']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={mtab === k} className={mtab === k ? 'on' : ''} onClick={() => setMtab(k)}>{l}</button>)}</div>
      <section className="c-list">
        <button className="rail" aria-label={panels.l ? 'Ders listesini aç' : 'Ders listesini daralt'} onClick={() => toggle('l')}>{panels.l ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button>
        <h2>Derslerim <button className="icon" aria-label="Ders ekle" onClick={() => setAdding(adding ? null : 'course')}><Plus size={16} /></button></h2>
        {adding === 'course' && <form onSubmit={addGroup}><input autoFocus placeholder="Ders adı" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Escape' && setAdding(null)} /></form>}
        {courses.map(c => (
          <button key={c.id} className={c.id === course?.id ? 'on' : ''} onClick={() => { setCourseId(c.id); setTopic(null); setMtab('items'); }}>
            <GraduationCap size={18} /><span>{c.name}<small>{c.item_count ?? 0} içerik</small></span>
          </button>
        ))}
        {!courses.length && !adding && !loadErr && <p className="hint">İlk dersini eklemek için + düğmesine bas.</p>}
        {loadErr && <p className="err">{loadErr}</p>}
      </section>

      <section className="c-items" onDrop={dropFiles}>
        {pdf ? <PdfView item={pdf} onClose={() => setPdf(null)} /> : course ? <>
          <h2>{course.name}<small>{course.item_count ?? 0} içerik</small></h2>
          <div className="chips">
            <button className={!topic ? 'on' : ''} onClick={() => setTopic(null)}>Tüm konular</button>
            {topics.map(t => (
              <span key={t.id} className="tchip">
                <button className={topic?.id === t.id ? 'on' : ''} onClick={() => setTopic(t)}>{t.name}</button>
                <button className={'st st-' + (t.status ?? 'todo')} aria-label={`${t.name} durumu: ${STATUS_LABEL[t.status ?? 'todo']}. Değiştirmek için tıkla`} onClick={() => cycle(t)}>{STATUS_LABEL[t.status ?? 'todo']}</button>
              </span>))}
            {adding === 'topic'
              ? <form onSubmit={addGroup}><input autoFocus placeholder="Konu adı" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Escape' && setAdding(null)} /></form>
              : <button aria-label="Konu ekle" onClick={() => setAdding('topic')}><Plus size={14} /> Konu</button>}
          </div>
          <div className="chips tabs">
            {tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} ({items.filter(i => k === 'all' || i.kind === k || (k === 'file' && !['note', 'image', 'pdf'].includes(i.kind))).length})</button>)}
          </div>
          {!shown.length && !ghosts.length && <p className="hint">Bu görünümde içerik yok. Sağdaki sohbete yazarak veya dosya ekleyerek başla.</p>}
          <div className="grid">
            {ghosts.map(o => (
              <div key={o.key} className="card ghost">
                {o.preview ? <img src={o.preview} alt="" /> : <div className="doc">{o.text ?? o.file?.name}</div>}
                <div className="meta"><small>{o.file?.name ?? o.text}</small></div>
                <small className="muted">{o.status === 'sending' ? 'Gönderiliyor…' : o.status === 'queued' ? 'Bağlantı bekleniyor…' : 'Kaydedilemedi'}</small>
              </div>
            ))}
            {shown.map(i => (
              <div key={i.id} className="card">
                {i.kind === 'audio' && i.url ? <div className="thumb aud"><audio controls preload="none" src={i.url} /></div> : (
                <button className="thumb" onClick={() => (i.kind === 'pdf' ? setPdf(i) : setView(i))}>
                  {i.kind === 'image' && i.url ? <img src={i.url} loading="lazy" alt={i.title} /> : <div className="doc">{i.kind === 'note' ? i.body : i.kind === 'pdf' ? 'PDF' : 'Dosya'}</div>}
                </button>)}
                <div className="meta"><small>{i.title}</small>
                  <button aria-label="Favori" className={i.is_favorite ? 'fav' : ''} onClick={() => star(i)}><Star size={15} fill={i.is_favorite ? 'currentColor' : 'none'} /></button>
                  <button aria-label="Sil" onClick={() => del(i)}><Trash2 size={15} /></button></div>
                <small className="muted">{day(i.created_at)} · {hm(i.created_at)}</small>
              </div>
            ))}
          </div>
        </> : <p className="hint">Bir ders seç.</p>}
      </section>

      <section className="c-chat" onDrop={dropFiles}>
        <button className="rail" aria-label={panels.r ? 'Notlarım panelini aç' : 'Notlarım panelini daralt'} onClick={() => toggle('r')}>{panels.r ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}</button>
        <header><b>Kendime Notlarım</b><small>{target ? target.name : 'Ders seçilmedi'}</small>
          <button aria-label="Mesajlarda ara" onClick={() => setFind(f => (f === null ? '' : null))}><Search size={16} /></button></header>
        {find !== null && <input className="find" autoFocus placeholder="Mesajlarda ara" value={find} onChange={e => setFind(e.target.value)} />}
        <div className="msgs">
          {msgs.map(m => (
            <div key={m.id} className="bubble">
              {m.kind === 'image' && m.url && <a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.title} /></a>}
              {m.kind === 'pdf' && <a className="file" href={m.url ?? undefined} target="_blank" rel="noreferrer"><FileText size={20} /><span>{m.title}<small>{Math.ceil((m.size_bytes ?? 0) / 1024)} KB</small></span></a>}
              {m.kind === 'audio' && m.url && <div className="voice"><audio controls preload="none" src={m.url} /><small>{m.title}</small></div>}
              {m.kind === 'file' && <a className="file" href={m.url ?? undefined} target="_blank" rel="noreferrer"><Paperclip size={18} /><span>{m.title}</span></a>}
              {m.kind === 'note' && <Note text={m.body ?? ''} />}
              <small>{hm(m.created_at)} <Check size={12} aria-label="Kaydedildi" />
                {!m.archived && <button onClick={() => archive(m)}>Arşive ekle</button>}</small>
            </div>
          ))}
          {mine.map(o => (
            <div key={o.key} className={'bubble ' + o.status}>
              {o.preview && <img src={o.preview} alt={o.file?.name} />}{o.file ? <p>{o.file.name}</p> : <Note text={o.text ?? ''} />}
              <small>{o.status === 'sending' ? 'Gönderiliyor…' : o.status === 'queued' ? 'Bağlantı bekleniyor…' : <><AlertCircle size={12} /> Kaydedilemedi <button onClick={() => target && run(o, target.id)}>Tekrar dene</button>
                <button onClick={() => { if (o.preview) URL.revokeObjectURL(o.preview); outbox.del(o.key); setOut(l => l.filter(x => x.key !== o.key)); }}>Sil</button></>}</small>
            </div>
          ))}
          <div ref={end} />
        </div>
        {!online && <p className="offline">Çevrimdışısın. Yazdıkların bu cihazda saklanıyor, bağlantı gelince otomatik gönderilecek.</p>}
        {staged.length > 0 && (
          <div className="staged">
            {staged.map(x => (
              <div key={x.id}><img src={x.preview} alt="Gönderilecek görsel" />
                <button aria-label="Düzenle" onClick={() => setEditing(x.id)}><Pencil size={13} /></button>
                <button aria-label="Kaldır" onClick={() => unstage(x.id)}><X size={13} /></button></div>))}
            <small>Enter ile gönder</small>
          </div>)}
        <form className="compose" onSubmit={submit}>
          <label aria-label="Dosya ekle"><Paperclip size={18} /><input type="file" multiple hidden onChange={e => { intake(Array.from(e.target.files ?? [])); e.target.value = ''; }} /></label>
          <button type="button" className="camera" aria-label="Fotoğraf çek" onClick={() => cam.current?.click()}><Camera size={18} /></button>
          <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={e => { send(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
          <Voice onFile={f => send([f])} />
          <textarea ref={box} rows={1} placeholder="Mesaj yaz…" value={text} onChange={e => edit(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
          <button className="send" aria-label="Gönder" disabled={!text.trim() && !staged.length}><Send size={18} /></button>
        </form>
        <label className="keep"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /> Görselleri orijinal kalitede yükle</label>
      </section>
      {editing && staged.find(x => x.id === editing) && (
        <ImageEditor file={staged.find(x => x.id === editing)!.file} onCancel={() => setEditing(null)}
          onDone={f => { setStaged(l => l.map(x => { if (x.id !== editing) return x; URL.revokeObjectURL(x.preview); return { ...x, file: f, preview: URL.createObjectURL(f) }; })); setEditing(null); box.current?.focus(); }} />)}
      {view && <Detail item={view} onClose={() => setView(null)} onChanged={() => { setView(null); reload(); }} />}
      {toast && <div role="status" className={'toast' + (toast.err ? ' bad' : '')}>{toast.t}</div>}
    </div>
  );
}
