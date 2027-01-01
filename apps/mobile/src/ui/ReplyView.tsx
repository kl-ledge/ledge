import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { useCodeCopy } from '@ledge/ui/documents/copy-code';
import type { Block, ReplyDoc, Section } from '@ledge/ui/reply/parse';
import { copy } from '../copy';

/** `code`, **bold**, *italic* and web links in a line; anything else stays text. */
const TOKEN = /(?<code>`[^`\n]+`)|\*\*(?<b>\S(?:.*?\S)?)\*\*(?!\*)|(?<![\w*])\*(?<i>[^\s*](?:[^*\n]*?[^\s*])?)\*(?![\w*])|\[(?<label>[^\]\n]+)\]\((?<to>https?:\/\/[^\s()<>]+(?:\([^\s()<>]*\)[^\s()<>]*)*)\)|(?<url>https?:\/\/[^\s<>"`*]+)/gi;
/** What a plain stretch of text becomes (the chat links the session names in it); the text itself by default. */
export type Plain = (text: string) => ReactNode;
const PlainText = createContext<Plain | undefined>(undefined);

/** A bare address ends before the sentence's own punctuation, and before a bracket it did not open. */
function bareUrl(raw: string): string {
  let url = raw.replace(/[.,;:!?'’»…]+$/, '');
  while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?'’»…]+$/, '');
  return url;
}

/** The marks that turn a text around: in a link they could dress its domain up. */
const TURNS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** A link's words without Markdown's marks around them. */
const unmarked = (label: string): string => label.replace(/`([^`]+)`/g, '$1').replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1').replace(/\*(\S(?:.*?\S)?)\*/g, '$1');

/**
 * A web address an agent wrote: it opens in a new tab on a tap, never by itself. Words that are not the address are followed by
 * its domain, and so is an address that carries an identifier (`https://bank.example@elsewhere.example`), so that a link never
 * hides where it goes. Each part keeps its own direction.
 */
function WebLink({ to, label }: { to: string; label: string }): ReactNode {
  let url: URL;
  try { url = new URL(to); } catch { return label; }
  const words = label.replace(TURNS, '');
  return <a href={to} target="_blank" rel="noopener noreferrer" className="link"><bdi>{words}</bdi>{(words !== to || url.username || url.password) && <> (<bdi>{url.host}</bdi>)</>}</a>;
}

export function inline(text: string, depth = 0, plain?: Plain): ReactNode[] {
  let n = 0;
  const T = (t: string): ReactNode[] => plain ? [<Fragment key={`t${n++}`}>{plain(t)}</Fragment>] : [t];
  if (depth > 2) return T(text);
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index;
    if (at > last) out.push(...T(text.slice(last, at)));
    const g = m.groups!;
    const bare = g.url ? bareUrl(g.url) : undefined;
    if (g.code) out.push(<code key={at} className="rounded-md bg-fg/[0.06] px-[5px] py-px font-mono text-[.92em] [overflow-wrap:anywhere]">{g.code.slice(1, -1)}</code>);
    else if (bare) out.push(<WebLink key={at} to={bare} label={bare} />);
    else if (g.to) out.push(<WebLink key={at} to={g.to} label={unmarked(g.label!)} />);
    else if (g.b) out.push(<strong key={at} className="font-semibold">{inline(g.b, depth + 1, plain)}</strong>);
    else out.push(<em key={at}>{inline(g.i!, depth + 1, plain)}</em>);
    last = at + (bare?.length ?? m[0].length);
  }
  if (last < text.length) out.push(...T(text.slice(last)));
  return out;
}

/** A code block with its copy button (#71, ledge-phone-copy-code-*.png): always shown, as no finger hovers; 28 px with a 44 px
 *  touch area that reaches to the left, as a tablet's thread ends at the text's edge, in a frame that does not scroll; after a
 *  tap it says « ✓ Copié » for 1.5 s. The block keeps a free corner on its right (4 + 28 + 6 px), so a line scrolled to its end
 *  stops before the button. */
function CodeBlock({ text, raw }: { text: string; raw: string }) {
  // The block as written, not as shown: trailing spaces and blank lines can be part of the code (review-qa, #71).
  const { done, copy: write } = useCodeCopy(raw);
  return (
    <div className="relative my-2.5">
      <pre className="overflow-x-auto rounded-lg bg-well p-2.5 pr-[38px] font-mono text-small leading-[1.6] whitespace-pre">{text}</pre>
      <button type="button" aria-label={copy.ui.copyCode} onClick={write}
        className={`absolute top-1 right-1 inline-flex h-7 min-w-7 items-center justify-center gap-[5px] rounded-lg border border-line bg-well px-[7px] text-meta leading-none font-medium after:absolute after:-inset-y-[9px] after:-right-[3px] after:-left-[15px] after:content-[''] ${done ? 'text-ok' : 'text-muted'}`}>
        {done
          ? <><svg className="size-[15px] flex-none" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>{copy.ui.copied}</>
          : <svg className="size-[15px] flex-none" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5V3.8A1.3 1.3 0 0 0 9.2 2.5H3.8A1.3 1.3 0 0 0 2.5 3.8v5.4a1.3 1.3 0 0 0 1.3 1.3h1.7" /></svg>}
      </button>
      <span className="sr-only" aria-live="polite">{done ? copy.ui.copied : ''}</span>
    </div>
  );
}

function BlockView({ b }: { b: Block }) {
  const plain = useContext(PlainText);
  switch (b.type) {
    case 'p': return <p>{inline(b.text, 0, plain)}</p>;
    case 'code': return <CodeBlock text={b.text} raw={b.raw} />;
    case 'list': {
      const L = b.ordered ? 'ol' : 'ul';
      return (
        <L className={`my-2.5 flex flex-col gap-1 pl-[18px] text-fg/80 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
          {b.items.map((it, i) => (
            <li key={i}>
              {it.checked !== undefined && <span aria-hidden="true">{it.checked ? '☑ ' : '☐ '}</span>}{inline(it.text, 0, plain)}
              {it.sub.length > 0 && <ul className="mt-1 flex list-[circle] flex-col gap-1 pl-4">{it.sub.map((x, j) => <li key={j}>{inline(x, 0, plain)}</li>)}</ul>}
            </li>
          ))}
        </L>
      );
    }
    case 'table': return (
      <div className="my-2.5 overflow-x-auto" tabIndex={0}>
        <table className="w-full border-collapse text-small">
          <thead><tr>{b.header.map((h, i) => <th key={i} className="border-b border-line px-2 py-1.5 font-semibold" style={{ textAlign: b.align[i] ?? 'left' }}>{inline(h, 0, plain)}</th>)}</tr></thead>
          <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="border-b border-line px-2 py-1.5 align-top" style={{ textAlign: b.align[j] ?? 'left' }}>{inline(c, 0, plain)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
    case 'quote': return <blockquote className="my-2.5 border-l-2 border-line pl-3 text-muted">{b.blocks.map((x, i) => <BlockView key={i} b={x} />)}</blockquote>;
  }
}

/** The « suite » section is a suggestion to read, never a button: it sends nothing. */
function SectionView({ s }: { s: Section }) {
  const plain = useContext(PlainText);
  const body = s.blocks.map((b, i) => <BlockView key={i} b={b} />);
  if (s.kind === 'next') {
    return (
      <div className="mt-3 rounded-card border border-info/[0.13] bg-info/[0.03] p-3">
        <div className="mb-1.5 text-meta font-medium tracking-[.5px] text-info uppercase">{copy.thread.suggestion}</div>
        {body}
      </div>
    );
  }
  return (
    <section>
      {s.title && <h3>{inline(s.title, 0, plain)}</h3>}
      {body}
    </section>
  );
}

/** What the agent said, read the way the PC reads it: a title, a lead, then its sections. */
export function ReplyView({ doc, plain }: { doc: ReplyDoc; plain?: Plain }) {
  return (
    <PlainText.Provider value={plain}>
      {doc.title && <strong className="say-title">{inline(doc.title, 0, plain)}</strong>}
      {doc.lead && <p>{inline(doc.lead, 0, plain)}</p>}
      {doc.sections.map((s, i) => <SectionView key={i} s={s} />)}
    </PlainText.Provider>
  );
}
