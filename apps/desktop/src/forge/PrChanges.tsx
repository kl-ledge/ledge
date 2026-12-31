import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react';
import { patchPrint, type PrDetail, type PrFile, type PrThread } from '@ledge/protocol';
import { useI18n } from '../i18n/lang';
import { Counts, DiffLine, Painted, SIGN } from './bits';
import { diffRows, isAux, rowOfLine, splitRows, type DiffRow } from './diffModel';
import { LineComment } from './LineComment';
import type { PrAgent } from './PrPage';
import { commentable, draftsLeft, fileGone, holdDrafts, isBlank, isOwn, lineGone, lineTexts, newDraft, withDrafts, type Draft, type LineText, type Review } from './review';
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
  /** The user's review, when their daemon keeps one; `canWrite`: lines can be commented now. */
  review?: Review; canWrite?: boolean;
  /** Who a session is, for the comments it offers. */
  writer?(by: string): PrAgent | null;
  /** « En bref », above the files. */
  brief?(goTo: (path: string) => void): ReactNode;
  /** « Ta review », on the right. */
  panel?: ReactNode;
}
/** What a file's lines need to be commented; `fresh`: the comment just asked for, which takes the keyboard. */
interface Writing { review: Review; texts: readonly LineText[]; gone: ReadonlySet<string>; fresh: string | null; writer?(by: string): PrAgent | null; onAdd?(at: LineText['at']): void;
  /** The comments just asked for, by the id their text has here. */
  drafts: ReadonlyMap<string, Draft>; onDraft(draft: Draft, id: string | null): void }

const SPLIT = 'desktop.prs.split';
const storedSplit = (): boolean => { try { return localStorage.getItem(SPLIT) === '1'; } catch { return false; } };
const folderOf = (path: string): string => path.split('/').slice(0, -1).join('/');

/** « Fichiers » (docs/mockups/mr-pr/index.html, « Modifications »): the changed files on the left, then each one's lines with their
 *  threads, in one column or side by side. */
export function PrChanges({ detail, ctx, at, seen, onSeen, readFile, onReload, reason, review, canWrite = false, writer, brief, panel }: PrChangesProps): JSX.Element {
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
  const [fresh, setFresh] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<readonly Draft[]>(() => (review ? draftsLeft(review.pr) : []));
  const kept = review ? lineTexts(review.texts) : [], { texts: mine, of: draftOf } = withDrafts(kept, drafts, review?.headSha ?? '');
  const change = (next: (all: readonly Draft[]) => readonly Draft[]) => setDrafts(all => { const to = next(all); if (review) holdDrafts(review.pr, to); return to; });
  const onDraft = (d: Draft, id: string | null) => {
    // Also when this page has gone meanwhile: the next one reads the same object.
    if (id !== null) d.id = id;
    change(all => (id === null ? all.filter(x => x !== d) : [...all]));
  };
  // A comment put aside or sent takes its field with it.
  useEffect(() => {
    for (const d of drafts) if (!d.shown && d.id !== undefined && kept.some(x => x.id === d.id)) d.shown = true;
    if (drafts.some(d => d.shown && !kept.some(x => x.id === d.id))) change(all => all.filter(d => !d.shown || kept.some(x => x.id === d.id)));
  });
  const gone = new Set(mine.filter(x => lineGone(x, detail.files)).map(x => x.id));
  const onAdd = review && canWrite ? ((to: LineText['at']) => {
    // An empty comment already waits on that line: it is that one.
    const empty = mine.find(x => isOwn(x) && x.state === 'proposed' && isBlank(review.pr, draftOf.get(x.id)?.key ?? x.id, x.body) && x.at.path === to.path && x.at.line === to.line);
    if (empty) { setFresh(null); setTimeout(() => setFresh(draftOf.get(empty.id)?.key ?? empty.id)); return; }
    // At once: what is typed next must find the field, not the app's shortcuts.
    const d = newDraft(to, kept);
    change(all => [...all, d]); setFresh(d.key);
  }) : undefined;
  const isOf = (y: LineText, x: PrFile) => y.at.path === x.path || y.at.path === x.from;
  // A comment on a file the request no longer changes keeps a place of its own, to be read again or put aside.
  const lost = new Map<string, LineText[]>();
  for (const y of mine) if (fileGone(y, detail.files)) lost.set(y.at.path, [...(lost.get(y.at.path) ?? []), y]);
  useEffect(() => {
    if (!at) return;
    if (lost.has(at.file)) sections.current.get(at.file)?.scrollIntoView?.({ block: 'start' });
    // A file put out of sight by the choices above comes back when it is asked for.
    else if (!shown.some(x => x.path === at.file || x.from === at.file)) { setNoAux(false); setSince(false); }
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  const writingOf = (x: PrFile): Writing | undefined => review && { review, gone, fresh, writer, drafts: draftOf, onDraft, texts: mine.filter(y => isOf(y, x)), ...(onAdd ? { onAdd } : {}) };
  const choose = (on: boolean) => { setSplit(on); try { localStorage.setItem(SPLIT, on ? '1' : '0'); } catch { /* kept for this page only */ } };
  if (!detail.files.length && !lost.size) return <p className="prp-empty">{f.noChange}</p>;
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
    <div className={`prp-dv${panel ? ' rv' : ''}`}>
      <nav className="prp-cd prp-tree" aria-label={f.changedFiles}><h2 className="prp-h">{f.changedFiles} <span>{shown.length}</span></h2>
        <div>{shown.map((x, i) => {
          const dir = folderOf(x.path), open = threadsOf(x).filter(y => y.resolvable && !y.resolved).length, count = open + mine.filter(y => isOf(y, x)).length;
          return [
            (i === 0 || dir !== folderOf(shown[i - 1]!.path)) && <div key={`d:${x.path}`} className="prp-fd" title={dir}>{dir.length > 30 ? `…${dir.slice(-28)}` : dir || f.root}</div>,
            <button key={x.path} type="button" className={`prp-fl${isSeen(x.path) ? ' seen' : ''}`} title={x.path} onClick={() => sections.current.get(x.path)?.scrollIntoView?.({ block: 'start' })}>
              <span>{x.path.split('/').pop()}</span>{count > 0 && <span className="prp-count" title={open ? f.fact.threads(open) : undefined}>{count}</span>}<Counts file={x} /></button>
          ];
        })}</div>
      </nav>
      <div className="prp-files">{brief?.(path => sections.current.get(path)?.scrollIntoView?.({ block: 'start' }))}{review && [...lost].map(([path, texts]) => (
        <section key={`lost:${path}`} className="prp-file" aria-label={path} ref={el => { if (el) sections.current.set(path, el); else sections.current.delete(path); }}>
          <header><span className="mono" title={path}>{path}</span><small>{f.fileLeft}</small></header>
          <div className="prp-lost">{texts.map(x => <div key={draftOf.get(x.id)?.key ?? x.id} className="prp-inl"><LineComment text={x} review={review} gone left focus={false} writer={isOwn(x) ? null : writer?.(x.by)} draft={draftOf.get(x.id)} onDraft={onDraft} /></div>)}</div>
        </section>
      ))}{shown.map(x => (
        <FileView key={`${since}:${x.path}`} file={x} split={split} threads={threadsOf(x)} writing={writingOf(x)} fullPatch={since ? detail.files.find(y => y.path === x.path)?.patch : undefined} whole={!since} ctx={ctx} target={target && (target.file === x.path || target.file === x.from) ? target : undefined}
          seen={isSeen(x.path)} onSeen={seen && onSeen && prints.has(x.path) ? on => onSeen(x.path, on ? prints.get(x.path)! : null) : undefined} readFile={readFile} onReload={onReload} reason={reason}
          mount={el => { if (el) sections.current.set(x.path, el); else sections.current.delete(x.path); }} />
      ))}</div>
      {panel && <aside className="prp-rail">{panel}</aside>}
    </div>
  </>;
}

/** Whether an element is on screen or close to it, and the height it last had: a file far away leaves only its place, so that a hundred
 *  of them stay light. One where the person is writing stays. */
function useNear(pinned: boolean): [(el: HTMLElement | null) => void, boolean, number | undefined] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(pinned || typeof IntersectionObserver === 'undefined');
  const height = useRef<number>(undefined);
  useEffect(() => { if (pinned) setNear(true); }, [pinned]);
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
  /** The comments being written on it, and the request's whole change of it when only its last part is shown. */
  writing?: Writing; fullPatch?: string;
  mount(el: HTMLElement | null): void;
}
/** One file: its head with « Vu », its lines or why there are none. Ticked, it folds. */
function FileView({ file, split, threads, target, seen, onSeen, whole, writing, fullPatch, ctx, readFile, onReload, reason, mount }: FileViewProps): JSX.Element {
  const { t } = useI18n();
  const f = t.forge;
  const box = useRef<HTMLElement>(null);
  // « Voir dans le diff » opens it even when it is ticked or long.
  const [asked, setAsked] = useState(!!target);
  // Once each time it is asked for: at the line, or at the file's head when the line is no longer there.
  const gone = useRef<DiffTarget>(undefined);
  useEffect(() => {
    if (!target || gone.current === target) return;
    if (!asked) { setAsked(true); return; }
    gone.current = target;
    const line = box.current?.querySelector('[data-hit]');
    (line ?? box.current)?.scrollIntoView?.({ block: line ? 'center' : 'start' });
  }, [target, asked]);
  const [loaded, setLoaded] = useState<{ patch: string } | { error: string; stale: boolean } | 'busy' | null>(null);
  // A push changes the file under what is being typed: only the patch read before goes.
  const [print, setPrint] = useState(file.print);
  if (print !== file.print) { setPrint(file.print); setLoaded(null); }
  const patch = file.patch ?? (loaded && loaded !== 'busy' && 'patch' in loaded ? loaded.patch : undefined);
  const shown = useRef(file.print);
  shown.current = file.print;
  const load = () => {
    const of = file.print, put = (x: NonNullable<typeof loaded>) => { if (shown.current === of) setLoaded(x); };
    setLoaded('busy');
    readFile(file.path).then(p => put({ patch: p }), (e: unknown) => put({ error: reason(e), stale: (e as { code?: string } | null)?.code === 'stale' }));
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
    return <Lines patch={patch} split={split} threads={threads} whole={whole} ctx={ctx} target={target} file={file} writing={writing} fullPatch={fullPatch ?? (whole ? patch : undefined)} />;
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
function Lines({ patch, split, threads, whole, ctx, target, file, writing, fullPatch }: { file: PrFile; writing?: Writing; fullPatch?: string; patch: string; split: boolean; threads: readonly PrThread[]; whole: boolean; ctx: TalkContext; target?: DiffTarget }): JSX.Element {
  const { t } = useI18n();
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
  const places = useMemo(() => (near && writing?.onAdd && fullPatch !== undefined ? commentable(file, fullPatch) : null), [near, !writing?.onAdd, file, fullPatch]);
  const notes = useMemo(() => {
    const on = new Map<number, LineText[]>(), loose: LineText[] = [];
    for (const x of writing?.texts ?? []) {
      const i = rowOfLine(rows, x.at.line, x.at.code);
      if (i < 0) loose.push(x); else on.set(i, [...(on.get(i) ?? []), x]);
    }
    return { on, loose };
  }, [rows, writing?.texts]);
  // One « + » for the Tab key in each file, the last one reached; the arrows go from line to line.
  const first = places ? rows.findIndex(r => r.new !== undefined && r.kind !== 'hunk' && r.kind !== 'del' && places.has(r.new)) : -1;
  const [reached, setStop] = useState<number>();
  const placed = (i: number | undefined) => { const r = i === undefined ? undefined : rows[i]; return r && r.kind !== 'hunk' && r.kind !== 'del' && r.new !== undefined ? places?.get(r.new) : undefined; };
  // After a push that line may be gone, or carry none.
  const stop = placed(reached) ? reached : first;
  if (!near) return <div ref={mount} className="prp-code" style={{ height: height ?? patch.split('\n').length * 20 + 8 }} />;
  const mine = (x: LineText) => {
    const draft = writing!.drafts.get(x.id), key = draft?.key ?? x.id;
    return <div key={key} className="prp-inl"><LineComment text={x} review={writing!.review} gone={writing!.gone.has(x.id)} focus={writing!.fresh === key} writer={isOwn(x) ? null : writing!.writer?.(x.by)} draft={draft} onDraft={writing!.onDraft} /></div>;
  };
  const talk = (...ids: (number | undefined)[]) => {
    const all = [...new Set(ids)].filter(i => i !== undefined);
    return [...all.flatMap(i => at.get(i) ?? []).map(x => <div key={x.id} className="prp-inl"><Thread thread={x} ctx={ctx} inDiff /></div>), ...all.flatMap(i => notes.on.get(i) ?? []).map(mine)];
  };
  const step = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...e.currentTarget.closest('.prp-code')!.querySelectorAll<HTMLElement>('.prp-plus')];
    e.preventDefault();
    all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  };
  const plus = (i: number | undefined): ReactNode => {
    const place = placed(i);
    return place && <button type="button" className="prp-plus" data-plus={place.line} tabIndex={i === stop ? 0 : -1} aria-label={t.forge.commentLine(place.line)} onFocus={() => setStop(i)} onKeyDown={step} onClick={() => writing!.onAdd!(place)}>+</button>;
  };
  const anchor = (i: number | undefined) => (i !== undefined && i === wanted ? { 'data-hit': '' } : {});
  return (
    <div ref={mount} className={`prp-code${split ? ' split' : ''}`}>
      {split
        ? splitRows(rows).map((p, k) => {
          if (p.hunk) return <DiffLine key={k} row={rows[p.left!]!} />;
          return <div key={k} className="prp-two" {...anchor(p.right === wanted ? p.right : p.left)}><Half row={p.left === undefined ? undefined : rows[p.left]} hit={p.left === wanted && rows[wanted]?.kind === 'del'} /><Half row={p.right === undefined ? undefined : rows[p.right]} after hit={p.right === wanted} add={plus(p.right)} />{talk(p.left, p.right)}</div>;
        })
        : rows.map((r, i) => <div key={i} {...anchor(i)}><DiffLine row={r} hit={i === wanted} add={plus(i)} />{talk(i)}</div>)}
      {whole && loose.map(x => <div key={x.id} className="prp-inl"><Thread thread={x} ctx={ctx} inDiff /></div>)}
      {whole && notes.loose.map(mine)}
    </div>
  );
}

/** One side of a line shown side by side; without a row, the empty place facing an added or a removed one. */
function Half({ row, after = false, hit, add }: { row?: DiffRow; after?: boolean; hit: boolean; add?: ReactNode }): JSX.Element {
  if (!row) return <div className="prp-ln none" />;
  return <div className={`prp-ln ${row.kind}${hit ? ' hit' : ''}`}>{add}<i>{after ? row.new : row.old}</i><span>{SIGN[row.kind]}</span><Painted text={row.text} /></div>;
}
