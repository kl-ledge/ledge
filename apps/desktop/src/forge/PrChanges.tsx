import { useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { patchPrint, type PrDetail, type PrFile, type PrThread } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { Counts, DiffLine, Painted, SIGN } from './bits';
import { diffRows, isAux, rowOfLine, splitRows, type DiffRow } from './diffModel';
import { Thread, type TalkContext } from './PrThreadTab';

/** Past this many changed lines, a file is folded until it is asked for. */
export const BIG_LINES = 260;
/** Where « Voir dans le diff » goes. */
export interface DiffTarget { file: string; line?: number; code?: string }
export interface PrChangesProps {
  detail: PrDetail; ctx: TalkContext; at?: DiffTarget;
  /** The files marked « Vu », with the print each was seen at; absent when the local daemon keeps none. */
  seen?: Readonly<Record<string, string>>;
  onSeen?(path: string, print: string | null): void;
  /** One file's patch, when the detail left it out for its size. Rejects with its reason, `stale` when the branch has moved. */
  readFile(path: string): Promise<string>;
  /** Reads the request again. */
  onReload(): void;
  /** A failure in words. */
  reason(e: unknown): string;
}

const SPLIT = 'desktop.prs.split';
const storedSplit = (): boolean => { try { return localStorage.getItem(SPLIT) === '1'; } catch { return false; } };
const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/');

/** « Fichiers » (docs/mockups/mr-pr/index.html, « Modifications »): the changed files on the left, then each one's lines with their
 *  threads, in one column or side by side. */
export function PrChanges({ detail, ctx, at, seen, onSeen, readFile, onReload, reason }: PrChangesProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const [split, setSplit] = useState(storedSplit);
  const [since, setSince] = useState(false);
  const [noAux, setNoAux] = useState(false);
  // A push while the page is open must not bring the reader back to that line.
  const head = useRef(detail.pr.headSha), target = head.current === detail.pr.headSha ? at : undefined;
  const sections = useRef(new Map<string, HTMLElement>());
  const files = since && detail.sinceMe ? detail.sinceMe.files : detail.files;
  const aux = files.filter(x => isAux(x.path)).length, canHide = aux > 0 && aux < files.length;
  const shown = noAux && canHide ? files.filter(x => !isAux(x.path)) : files;
  // « Vu » is about the file's whole change, whichever view it is ticked in.
  const prints = useMemo(() => new Map(detail.files.map(x => [x.path, x.print ?? (x.patch ? patchPrint(x.patch) : detail.pr.headSha)])), [detail]);
  const isSeen = (path: string) => seen?.[path] !== undefined && seen[path] === prints.get(path);
  const threadsOf = (x: PrFile) => detail.threads.filter(y => y.file !== undefined && (y.file === x.path || y.file === x.from));
  const choose = (on: boolean) => { setSplit(on); try { localStorage.setItem(SPLIT, on ? '1' : '0'); } catch { /* kept for this page only */ } };
  if (!detail.files.length) return <p className="prp-empty">{f.noChange}</p>;
  const pair = (on: boolean, set: (v: boolean) => void, labels: readonly [string, string]) => (
    <div className="prp-seg" role="group" aria-label={labels.join(', ')}>{labels.map((l, i) => <button key={l} type="button" aria-pressed={on === !!i} onClick={() => set(!!i)}>{l}</button>)}</div>
  );
  return <>
    <div className="prp-bar">
      {pair(split, choose, [f.unified, f.sideBySide])}
      {detail.sinceMe && pair(since, setSince, [f.wholePr(f.prKind[detail.pr.forge]), f.sinceMe])}
      {canHide && <label><input type="checkbox" checked={noAux} onChange={e => setNoAux(e.target.checked)} />{f.hideAux(aux)}</label>}
      {seen && <small>{f.seenCount(files.filter(x => isSeen(x.path)).length, files.length)}</small>}
    </div>
    <div className="prp-dv">
      <nav className="prp-cd prp-tree" aria-label={f.changedFiles}><h2 className="prp-h">{f.changedFiles} <span>{shown.length}</span></h2>
        <div>{shown.map((x, i) => {
          const dir = folderOf(x.path), open = threadsOf(x).filter(y => y.resolvable && !y.resolved).length;
          return [
            (i === 0 || dir !== folderOf(shown[i - 1]!.path)) && <div key={`d:${x.path}`} className="prp-fd" title={dir}>{dir.length > 30 ? `…${dir.slice(-28)}` : dir || f.root}</div>,
            <button key={x.path} type="button" className={`prp-fl${isSeen(x.path) ? ' seen' : ''}`} title={x.path} onClick={() => sections.current.get(x.path)?.scrollIntoView?.({ block: 'start' })}>
              <span>{x.path.split('/').pop()}</span>{open > 0 && <span className="prp-count" title={f.fact.threads(open)}>{open}</span>}<Counts file={x} /></button>
          ];
        })}</div>
      </nav>
      <div className="prp-files">{shown.map(x => (
        <FileView key={`${since}:${x.path}:${x.print ?? ''}`} file={x} split={split} threads={threadsOf(x)} whole={!since} ctx={ctx} target={target && (target.file === x.path || target.file === x.from) ? target : undefined}
          seen={isSeen(x.path)} onSeen={seen && onSeen && prints.has(x.path) ? on => onSeen(x.path, on ? prints.get(x.path)! : null) : undefined} readFile={readFile} onReload={onReload} reason={reason}
          mount={el => { if (el) sections.current.set(x.path, el); else sections.current.delete(x.path); }} />
      ))}</div>
    </div>
  </>;
}

/** Whether an element is on screen or close to it, and the height it last had: a file far away leaves only its place, so that a hundred
 *  of them stay light. One where the person is writing stays. */
function useNear(pinned: boolean): [(el: HTMLElement | null) => void, boolean, number | undefined] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(pinned || typeof IntersectionObserver === 'undefined');
  const height = useRef<number>(undefined);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver(all => {
      const on = all.at(-1)!.isIntersecting;
      if (!on && el.contains(document.activeElement)) return;
      if (!on) height.current = el.offsetHeight;
      setNear(on);
    }, { root: el.closest('.prp-scroll'), rootMargin: '900px 0px' });
    seen.observe(el);
    return () => seen.disconnect();
  }, [el]);
  return [setEl, near, height.current];
}

interface FileViewProps extends Pick<PrChangesProps, 'ctx' | 'readFile' | 'onReload' | 'reason'> {
  file: PrFile; split: boolean; threads: readonly PrThread[]; target?: DiffTarget; seen: boolean; onSeen?(on: boolean): void;
  /** The request's whole change, not only its last part: a thread whose line is not in it is then shown under it. */
  whole: boolean;
  mount(el: HTMLElement | null): void;
}
/** One file: its head with « Vu », its lines or why there are none. Ticked, it folds. */
function FileView({ file, split, threads, target, seen, onSeen, whole, ctx, readFile, onReload, reason, mount }: FileViewProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const box = useRef<HTMLElement>(null);
  // Once, when the page opens on this file: at the line asked for, or at its head when the line is no longer there.
  useEffect(() => {
    if (!target) return;
    const line = box.current?.querySelector('[data-hit]');
    (line ?? box.current)?.scrollIntoView?.({ block: line ? 'center' : 'start' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // « Voir dans le diff » opens it even when it is ticked or long.
  const [asked, setAsked] = useState(!!target);
  const [loaded, setLoaded] = useState<{ patch: string } | { error: string; stale: boolean } | 'busy' | null>(null);
  const patch = file.patch ?? (loaded && loaded !== 'busy' && 'patch' in loaded ? loaded.patch : undefined);
  const load = () => {
    setLoaded('busy');
    readFile(file.path).then(p => setLoaded({ patch: p }), (e: unknown) => setLoaded({ error: reason(e), stale: (e as { code?: string } | null)?.code === 'stale' }));
  };
  const line = (text: string, action?: ReactNode) => <div className="prp-big" role={loaded && typeof loaded === 'object' && 'error' in loaded ? 'alert' : undefined}><span>{text}</span>{action}</div>;
  const body = (): ReactNode => {
    if (seen && !asked) return null;
    if (patch === undefined) {
      if (loaded === 'busy') return line(f.loading);
      if (loaded && 'error' in loaded) return loaded.stale ? line(f.fileMoved, <button type="button" className="prs-btn" onClick={onReload}>{f.reload}</button>) : line(f.notRead(loaded.error), <button type="button" className="prs-btn" onClick={load}>{f.retry}</button>);
      if (file.more) return line(f.longFile, <button type="button" className="prs-btn" onClick={load}>{f.load}</button>);
      return line(file.change === 'renamed' && !file.added && !file.removed ? f.onlyRenamed : file.added || file.removed ? f.noPatch : f.noText);
    }
    if (file.added + file.removed > BIG_LINES && !asked && file.patch !== undefined) return line(f.bigFile(file.added + file.removed), <button type="button" className="prs-btn" onClick={() => setAsked(true)}>{f.unfold}</button>);
    return <Lines patch={patch} split={split} threads={threads} whole={whole} ctx={ctx} target={target} />;
  };
  return (
    <section className="prp-file" ref={el => { box.current = el; mount(el); }} aria-label={file.path}>
      <header><span className="mono" title={file.path}>{file.path}</span><Counts file={file} />{file.change && <small>{file.change === 'renamed' ? f.renamedFrom(file.from ?? '') : f.change[file.change]}</small>}
        {onSeen && <label><input type="checkbox" checked={seen} onChange={e => { setAsked(false); onSeen(e.target.checked); }} />{f.seen}</label>}</header>
      {body()}
    </section>
  );
}

/** A file's lines, each with the threads it carries. */
function Lines({ patch, split, threads, whole, ctx, target }: { patch: string; split: boolean; threads: readonly PrThread[]; whole: boolean; ctx: TalkContext; target?: DiffTarget }): JSX.Element {
  const [mount, near, height] = useNear(!!target);
  const rows = useMemo(() => (near ? diffRows(patch) : []), [near, patch]);
  const { at, loose, wanted } = useMemo(() => {
    const at = new Map<number, PrThread[]>(), loose: PrThread[] = [];
    for (const x of threads) {
      const i = x.line === undefined ? -1 : rowOfLine(rows, x.line, x.code);
      if (i < 0) loose.push(x); else at.set(i, [...(at.get(i) ?? []), x]);
    }
    return { at, loose, wanted: target?.line === undefined ? -1 : rowOfLine(rows, target.line, target.code) };
  }, [rows, threads, target]);
  if (!near) return <div ref={mount} className="prp-code" style={{ height: height ?? patch.split('\n').length * 20 + 8 }} />;
  const talk = (...ids: (number | undefined)[]) => [...new Set(ids)].flatMap(i => (i === undefined ? [] : at.get(i) ?? [])).map(x => <div key={x.id} className="prp-inl"><Thread thread={x} ctx={ctx} inDiff /></div>);
  const anchor = (i: number | undefined) => (i !== undefined && i === wanted ? { 'data-hit': '' } : {});
  return (
    <div ref={mount} className={`prp-code${split ? ' split' : ''}`}>
      {split
        ? splitRows(rows).map((p, k) => {
          if (p.hunk) return <DiffLine key={k} row={rows[p.left!]!} />;
          return <div key={k} className="prp-two" {...anchor(p.right === wanted ? p.right : p.left)}><Half row={p.left === undefined ? undefined : rows[p.left]} hit={p.left === wanted && rows[wanted]?.kind === 'del'} /><Half row={p.right === undefined ? undefined : rows[p.right]} after hit={p.right === wanted} />{talk(p.left, p.right)}</div>;
        })
        : rows.map((r, i) => <div key={i} {...anchor(i)}><DiffLine row={r} hit={i === wanted} />{talk(i)}</div>)}
      {whole && loose.map(x => <div key={x.id} className="prp-inl"><Thread thread={x} ctx={ctx} inDiff /></div>)}
    </div>
  );
}

/** One side of a line shown side by side; without a row, the empty place facing an added or a removed one. */
function Half({ row, after = false, hit }: { row?: DiffRow; after?: boolean; hit: boolean }): JSX.Element {
  if (!row) return <div className="prp-ln none" />;
  return <div className={`prp-ln ${row.kind}${hit ? ' hit' : ''}`}><i>{after ? row.new : row.old}</i><span>{SIGN[row.kind]}</span><Painted text={row.text} /></div>;
}
