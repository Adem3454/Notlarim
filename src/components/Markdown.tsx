import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkBreaks from 'remark-breaks';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { common } from 'lowlight';
import x86asm from 'highlight.js/lib/languages/x86asm';
import 'katex/dist/katex.min.css';

// Ham HTML çalıştırılmaz (react-markdown varsayılanı). Hatalı formül çökmez, kaynak metin kırmızı görünür.
export default function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkMath, remarkBreaks]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }],
          [rehypeHighlight, { languages: { ...common, x86asm }, aliases: { x86asm: ['asm', 'nasm', 's'] }, detect: false, ignoreMissing: true }]]}
        components={{ a: ({ node: _n, ...p }) => <a {...p} target="_blank" rel="noreferrer noopener" /> }}
      >{text}</ReactMarkdown>
    </div>
  );
}
