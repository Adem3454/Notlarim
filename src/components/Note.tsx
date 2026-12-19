import { lazy, Suspense } from 'react';

const Markdown = lazy(() => import('./Markdown'));
// Düz yazı hızını korumak için Markdown yalnızca işaret içeren notlarda yüklenir.
const marked = /(\$\$|\$[^\s$][^$\n]*\$|```|^#{1,6} |\*\*|__|^\s*[-*] |^\s*\d+\. |`[^`\n]+`|\[[^\]]+\]\([^)]+\)|^> )/m;

export default function Note({ text }: { text: string }) {
  const plain = <p className="plain">{text}</p>;
  return marked.test(text) ? <Suspense fallback={plain}><Markdown text={text} /></Suspense> : plain;
}
