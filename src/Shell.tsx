import { useEffect, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { Archive, BookOpen, Cloud, GraduationCap, Home, LogOut, Search, Settings, Star, X } from 'lucide-react';
import { api, authClient } from './lib/api';

export const PAGES = [
  { id: 'ana', label: 'Ana Sayfa', icon: Home },
  { id: 'dersler', label: 'Dersler', icon: GraduationCap },
  { id: 'arsiv', label: 'Arşiv', icon: Archive },
  { id: 'arama', label: 'Arama', icon: Search },
  { id: 'favoriler', label: 'Favoriler', icon: Star },
  { id: 'ayarlar', label: 'Ayarlar', icon: Settings },
] as const;
export type Page = (typeof PAGES)[number]['id'];

const fromHash = (): Page => PAGES.find(p => '#' + p.id === location.hash)?.id ?? 'ana';
export const go = (p: Page) => { location.hash = p; };
export function usePage() {
  const [page, setPage] = useState(fromHash);
  useEffect(() => {
    const on = () => setPage(fromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return page;
}

const size = (b: number) => (b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(1) + ' GB' : Math.ceil(b / 1024 ** 2) + ' MB');

export function StorageMeter({ page }: { page: Page }) {
  const [s, setS] = useState<{ used: number; quota: number } | null>(null);
  useEffect(() => { api.storage().then(setS).catch(() => setS(null)); }, [page]);
  if (!s) return null;
  return (
    <div className="storage">
      <Cloud size={22} />
      <div><span>Depolama Kullanımı</span><b>{size(s.used)} / {size(s.quota)}</b></div>
      <progress value={s.used} max={s.quota} />
    </div>
  );
}

type Props = {
  page: Page; query: string; onQuery: (q: string) => void; onSignOut: () => void;
  onDrop: (files: File[]) => void; children: ReactNode;
};

export default function Shell({ page, query, onQuery, onSignOut, onDrop, children }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  useEffect(() => { authClient.getSession().then(r => setName(r.data?.user?.name ?? '')); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); }
      if (e.key === 'Escape' && document.activeElement === input.current) { onQuery(''); input.current?.blur(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onQuery]);
  const drop = (e: DragEvent) => { e.preventDefault(); onDrop(Array.from(e.dataTransfer.files)); };

  return (
    <div className="shell" onDragOver={e => e.preventDefault()} onDrop={drop}>
      <aside>
        <div className="brand"><BookOpen size={30} /><div><b>Notera</b><small>Tüm notların tek yerde</small></div></div>
        <nav>
          {PAGES.map(({ id, label, icon: Icon }) => (
            <a key={id} href={'#' + id} className={page === id ? 'on' : ''} aria-current={page === id ? 'page' : undefined}>
              <Icon size={18} /><span>{label}</span>
            </a>
          ))}
        </nav>
        <div className="foot">
          <StorageMeter page={page} />
          <a href="#ayarlar" className="user"><i>{(name[0] ?? '?').toLocaleUpperCase('tr')}</i><span>{name}</span></a>
          <button onClick={onSignOut}><LogOut size={18} /><span>Çıkış Yap</span></button>
        </div>
      </aside>
      <header className="top">
        <Search size={16} />
        <input ref={input} value={query} placeholder="Notlarda, dosyalarda veya derslerde ara..." aria-label="Ara"
          onChange={e => { onQuery(e.target.value); go('arama'); }} />
        {query && <button aria-label="Aramayı temizle" onClick={() => onQuery('')}><X size={16} /></button>}
      </header>
      <main>{children}</main>
    </div>
  );
}
