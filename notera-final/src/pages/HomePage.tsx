import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { FileText, Image as Img, StickyNote, Trash2 } from 'lucide-react';
import { api, authClient } from '../lib/api';
import type { Group, Item, Plan, Session } from '../lib/api';
import { StorageMeter } from '../Shell';
import { Detail } from './Library';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const days = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const when = (d: string) => new Date(d).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Row({ i, open }: { i: Item; open: (i: Item) => void }) {
  const Icon = i.kind === 'note' ? StickyNote : i.kind === 'image' ? Img : FileText;
  return <li><button onClick={() => open(i)}><Icon size={16} /><span>{i.title}</span><small>{when(i.created_at!)}</small></button></li>;
}

export default function HomePage() {
  const [name, setName] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [courses, setCourses] = useState<Group[]>([]);
  const [err, setErr] = useState('');
  const [view, setView] = useState<Item | null>(null);
  const load = useCallback(async () => {
    try {
      const [i, s, p, c] = await Promise.all([api.query({}), api.schedule(), api.plans(), api.groups(null)]);
      setItems(i.slice(0, 30)); setSessions(s); setPlans(p); setCourses(c); setErr('');
    } catch (e) { setErr(msg(e)); }
  }, []);
  useEffect(() => { load(); authClient.getSession().then(r => setName(r.data?.user?.name ?? '')); }, [load]);

  const today = ((new Date().getDay() + 6) % 7) + 1;
  const todays = sessions.filter(s => s.weekday === today);
  const todo = plans.filter(p => !p.done);
  const act = async (f: () => Promise<unknown>) => { try { await f(); await load(); } catch (e) { setErr(msg(e)); } };
  const addSession = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget); const form = e.currentTarget;
    act(async () => { await api.addSession({ groupId: String(f.get('g')), weekday: Number(f.get('d')), starts: String(f.get('s')), ends: String(f.get('e')), topic: String(f.get('t') ?? '') }); form.reset(); });
  };
  const addPlan = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget); const form = e.currentTarget;
    act(async () => { await api.addPlan({ title: String(f.get('t')), dueAt: new Date(String(f.get('w'))).toISOString(), groupId: String(f.get('g')) || undefined }); form.reset(); });
  };

  return (
    <div className="home">
      <section className="hero"><h1>Merhaba{name ? ` ${name}` : ''}!</h1>
        <p>{todays.length ? `Bugün ${todays.length} dersin var.` : 'Bugün için kayıtlı dersin yok.'}</p></section>
      {err && <p className="err">{err}</p>}
      <section className="panel"><h2>Bugünün Dersleri</h2>
        <ul>{todays.map(s => <li key={s.id}><span><b>{s.course}</b>{s.topic && <small> · {s.topic}</small>}</span><small>{s.starts}–{s.ends}</small></li>)}</ul>
        <details><summary>Ders programı ({sessions.length})</summary>
          <ul>{sessions.map(s => <li key={s.id}><span>{days[s.weekday - 1]} {s.starts}–{s.ends} · {s.course}</span>
            <button aria-label="Sil" onClick={() => act(() => api.delSession(s.id))}><Trash2 size={14} /></button></li>)}</ul>
          {courses.length ? (
            <form className="mini" onSubmit={addSession}>
              <select name="g" aria-label="Ders">{courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <select name="d" aria-label="Gün" defaultValue={today}>{days.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select>
              <input name="s" type="time" required aria-label="Başlangıç" /><input name="e" type="time" required aria-label="Bitiş" />
              <input name="t" placeholder="Konu (isteğe bağlı)" /><button className="primary">Ekle</button>
            </form>) : <p className="hint">Önce Dersler sayfasından bir ders ekle.</p>}
        </details>
      </section>
      <section className="panel"><h2>Yaklaşan Çalışma Planı</h2>
        <ul>{todo.map(p => <li key={p.id}><label><input type="checkbox" onChange={() => act(() => api.donePlan(p.id, true))} /> {p.title}{p.course && <small> · {p.course}</small>}</label>
          <small>{when(p.due_at)}</small><button aria-label="Sil" onClick={() => act(() => api.delPlan(p.id))}><Trash2 size={14} /></button></li>)}</ul>
        {!todo.length && <p className="hint">Planlanmış çalışma yok.</p>}
        <form className="mini" onSubmit={addPlan}>
          <input name="t" required placeholder="Ne çalışacaksın?" /><input name="w" type="datetime-local" required aria-label="Zaman" />
          <select name="g" aria-label="Ders"><option value="">Dersi yok</option>{courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <button className="primary">Planla</button></form>
      </section>
      <section className="panel"><h2>Son Eklenen Notlar</h2>
        <ul className="rows">{items.filter(i => i.kind === 'note').slice(0, 5).map(i => <Row key={i.id} i={i} open={setView} />)}</ul>
        {!items.some(i => i.kind === 'note') && <p className="hint">Henüz not yok.</p>}</section>
      <section className="panel"><h2>Son Eklenen Fotoğraflar ve PDF'ler</h2>
        <ul className="rows">{items.filter(i => i.kind !== 'note').slice(0, 5).map(i => <Row key={i.id} i={i} open={setView} />)}</ul>
        {!items.some(i => i.kind !== 'note') && <p className="hint">Henüz dosya yok.</p>}</section>
      <StorageMeter page="ana" />
      {view && <Detail item={view} onClose={() => setView(null)} onChanged={() => { setView(null); load(); }} />}
    </div>
  );
}
