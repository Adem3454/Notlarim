import type { Item } from './api';

// Başka sayfalardan bir derse/konuya (ve isteğe bağlı bir içeriğe) gitmek için: Dersler sayfası bekleyen hedefi alıp açar.
export type Target = { groupId: string; item?: Item };
let pending: Target | null = null;
function go(t: Target) {
  pending = t;
  if (location.hash === '#dersler') window.dispatchEvent(new Event('notera:open'));
  else location.hash = 'dersler';
}
export const openItem = (item: Item) => { if (item.group_id) go({ groupId: item.group_id, item }); };
export const openGroup = (groupId: string) => go({ groupId });
export const takePending = () => { const p = pending; pending = null; return p; };
