import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, Check, FileText, GraduationCap, Paperclip, Plus, Search, Send, Star, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { Group, Item } from '../lib/api';
import { prepareImage } from '../lib/compressImage';
import { Detail } from './Library';

type Out = { key: string; text?: string; file?: File; preview?: string; status: 'sending' | 'failed'; error?: string };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const hm = (d?: string) => (d ? new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '');
const day = (d?: string) => (d ? new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '');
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
      setOut(l => l.filter(x => x.key !== o.key));
      say('Kaydedildi');
    } catch (e) {
      setOut(l => l.map(x => (x.key === o.key ? { ...x, status: 'failed', error: msg(e) } : x)));
      say('Kaydedilemedi: ' + msg(e), true);
    }
  }, [keep]);

  const send = useCallback((files: File[], body?: string) => {
    if (!target) return say('Önce bir ders seç.', true);
    for (const file of files) run({ key: crypto.randomUUID(), file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined, status: 'sending' }, target.id);
    if (body?.trim()) run({ key: crypto.randomUUID(), text: body.trim(), status: 'sending' }, target.id);
  }, [target, run]);

  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) { e.preventDefault(); send(files); }
    };
    const key = (e: KeyboardEvent) => { if (e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); box.current?.focus(); } };
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('paste', paste); window.removeEventListener('keydown', key); };
  }, [send]);

  const submit = (e?: FormEvent) => { e?.preventDefault(); send([], text); setText(''); };
  const addGroup = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (n) try { await api.addGroup(n, adding === 'topic' ? course!.id : null); } catch (e2) { say(msg(e2), true); }
    setName(''); setAdding(null); adding === 'topic' ? reload() : loadCourses();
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
    <div className="cols">
      <section className="c-list">
        <h2>Derslerim <button className="icon" aria-label="Ders ekle" onClick={() => setAdding(adding ? null : 'course')}><Plus size={16} /></button></h2>
        {adding === 'course' && <form onSubmit={addGroup}><input autoFocus placeholder="Ders adı" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Escape' && setAdding(null)} /></form>}
        {courses.map(c => (
          <button key={c.id} className={c.id === course?.id ? 'on' : ''} onClick={() => { setCourseId(c.id); setTopic(null); }}>
            <GraduationCap size={18} /><span>{c.name}<small>{c.item_count ?? 0} içerik</small></span>
          </button>
        ))}
        {!courses.length && !adding && !loadErr && <p className="hint">İlk dersini eklemek için + düğmesine bas.</p>}
        {loadErr && <p className="err">{loadErr}</p>}
      </section>

      <section className="c-items">
        {course ? <>
          <h2>{course.name}<small>{course.item_count ?? 0} içerik</small></h2>
          <div className="chips">
            <button className={!topic ? 'on' : ''} onClick={() => setTopic(null)}>Tüm konular</button>
            {topics.map(t => <button key={t.id} className={topic?.id === t.id ? 'on' : ''} onClick={() => setTopic(t)}>{t.name}</button>)}
            {adding === 'topic'
              ? <form onSubmit={addGroup}><input autoFocus placeholder="Konu adı" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Escape' && setAdding(null)} /></form>
              : <button aria-label="Konu ekle" onClick={() => setAdding('topic')}><Plus size={14} /> Konu</button>}
          </div>
          <div className="chips tabs">
            {tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} ({items.filter(i => k === 'all' || i.kind === k || (k === 'file' && !['note', 'image', 'pdf'].includes(i.kind))).length})</button>)}
          </div>
          {!shown.length && <p className="hint">Bu görünümde içerik yok. Sağdaki sohbete yazarak veya dosya ekleyerek başla.</p>}
          <div className="grid">
            {shown.map(i => (
              <div key={i.id} className="card">
                <button className="thumb" onClick={() => setView(i)}>
                  {i.kind === 'image' && i.url ? <img src={i.url} loading="lazy" alt={i.title} /> : <div className="doc">{i.kind === 'note' ? i.body : i.kind === 'pdf' ? 'PDF' : 'Dosya'}</div>}
                </button>
                <div className="meta"><small>{i.title}</small>
                  <button aria-label="Favori" className={i.is_favorite ? 'fav' : ''} onClick={() => star(i)}><Star size={15} fill={i.is_favorite ? 'currentColor' : 'none'} /></button>
                  <button aria-label="Sil" onClick={() => del(i)}><Trash2 size={15} /></button></div>
                <small className="muted">{day(i.created_at)} · {hm(i.created_at)}</small>
              </div>
            ))}
          </div>
        </> : <p className="hint">Bir ders seç.</p>}
      </section>

      <section className="c-chat">
        <header><b>Kendime Notlarım</b><small>{target ? target.name : 'Ders seçilmedi'}</small>
          <button aria-label="Mesajlarda ara" onClick={() => setFind(f => (f === null ? '' : null))}><Search size={16} /></button></header>
        {find !== null && <input className="find" autoFocus placeholder="Mesajlarda ara" value={find} onChange={e => setFind(e.target.value)} />}
        <div className="msgs">
          {msgs.map(m => (
            <div key={m.id} className="bubble">
              {m.kind === 'image' && m.url && <a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt={m.title} /></a>}
              {m.kind === 'pdf' && <a className="file" href={m.url ?? undefined} target="_blank" rel="noreferrer"><FileText size={20} /><span>{m.title}<small>{Math.ceil((m.size_bytes ?? 0) / 1024)} KB</small></span></a>}
              {m.kind === 'file' && <a className="file" href={m.url ?? undefined} target="_blank" rel="noreferrer"><Paperclip size={18} /><span>{m.title}</span></a>}
              {m.kind === 'note' && <p>{m.body}</p>}
              <small>{hm(m.created_at)} <Check size={12} aria-label="Kaydedildi" />
                {!m.archived && <button onClick={() => archive(m)}>Arşive ekle</button>}</small>
            </div>
          ))}
          {out.map(o => (
            <div key={o.key} className={'bubble ' + o.status}>
              {o.preview && <img src={o.preview} alt={o.file?.name} />}<p>{o.file ? o.file.name : o.text}</p>
              <small>{o.status === 'sending' ? 'Gönderiliyor…' : <><AlertCircle size={12} /> Kaydedilemedi <button onClick={() => target && run(o, target.id)}>Tekrar dene</button>
                <button onClick={() => { if (o.preview) URL.revokeObjectURL(o.preview); if (o.text && !text) setText(o.text); setOut(l => l.filter(x => x.key !== o.key)); }}>Vazgeç</button></>}</small>
            </div>
          ))}
          <div ref={end} />
        </div>
        <form className="compose" onSubmit={submit}>
          <label aria-label="Dosya ekle"><Paperclip size={18} /><input type="file" multiple hidden onChange={e => { send(Array.from(e.target.files ?? [])); e.target.value = ''; }} /></label>
          <textarea ref={box} rows={1} placeholder="Mesaj yaz…" value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
          <button className="send" aria-label="Gönder" disabled={!text.trim()}><Send size={18} /></button>
        </form>
        <label className="keep"><input type="checkbox" checked={keep} onChange={e => setKeep(e.target.checked)} /> Görselleri orijinal kalitede yükle</label>
      </section>
      {view && <Detail item={view} onClose={() => setView(null)} onChanged={() => { setView(null); reload(); }} />}
      {toast && <div role="status" className={'toast' + (toast.err ? ' bad' : '')}>{toast.t}</div>}
    </div>
  );
}
