import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { copy, locale } from '../copy';
import { composerState, MESSAGE_MAX } from '../model/thread';
import { parseRoute } from '../router';
import { askedBy } from '../screens/TaskFoot';
import { replyProblem } from '../screens/Reply';
import { loadDraft, saveDraft } from '../state/drafts';
import { useMobile } from '../state/store';
import { iconButtonClass } from '../ui/Button';
import { useDialog, useVisible } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { Segmented } from '../ui/Segmented';
import { kitButtonClass } from '../ui/kit/Controls';
import { waitsForYou } from '../agents/standing';
import { MockupFailed, type MockupFailure, type MockupFile } from './client';
import type { MockupsValue } from './context';
import { showMockup } from './frame';
import type { Layer } from './layers';
import { byline } from './Tiles';

/** A computer's width, drawn smaller to fit. */
const COMPUTER = 1180;
/** A phone's width, on a screen wider than one. */
const PHONE = 430;

type State = { step: 'coming'; got: number; of: number } | { step: 'here'; file: MockupFile } | { step: 'failed'; why: MockupFailure | 'frame' };
const coming: State = { step: 'coming', got: 0, of: 0 };
const mb = (n: number) => (n / (1024 * 1024)).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** A live page, at a phone's or a computer's width. */
function Page({ file, title, wide, onFailed }: { file: MockupFile; title: string; wide: boolean; onFailed(): void }) {
  const box = useRef<HTMLDivElement>(null), frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const failed = useRef(onFailed);
  failed.current = onFailed;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (typeof ResizeObserver !== 'function') return;
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  useEffect(() => showMockup(frame.current!, new TextDecoder().decode(file.bytes), { failed: () => failed.current() }), [file]);
  const width = wide ? Math.max(COMPUTER, size.w) : size.w < 500 ? size.w : PHONE;
  const scale = wide && size.w ? size.w / width : 1;
  // Only its size changes with the width: the page keeps running, and what was done in it.
  return <div ref={box} className="mk-live"><iframe ref={frame} title={title} style={{ width, height: size.h / scale, transform: `scale(${scale})`, marginInline: wide ? 0 : 'auto' }} /></div>;
}

function Picture({ file, title, large, onFailed }: { file: MockupFile; title: string; large: boolean; onFailed(): void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([file.bytes], { type: 'image/png' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return <div className="mk-picture" data-large={large || undefined} tabIndex={large ? 0 : undefined}>{url && <img src={url} alt={title} onError={onFailed} />}</div>;
}

/** Why it did not open, in plain words, and what can be done. */
function Failed({ why, onRetry }: { why: MockupFailure | 'frame'; onRetry(): void }) {
  const C = copy.mockups;
  const t = why === 'too_large' ? C.failed.tooLarge : why === 'gone' || why === 'unknown' ? C.failed.gone : why === 'offline' ? C.failed.offline : C.failed.other;
  // Too heavy, it would fail again; offline, it opens by itself once the PC is back.
  return (
    <div role="alert" className="mk-state">
      <Icon name={why === 'offline' ? 'wifioff' : 'mockup'} className="size-8 text-muted" />
      <b>{t.title}</b><p>{t.body}</p>
      {why !== 'too_large' && why !== 'offline' && <button type="button" className="mk-retry" onClick={onRetry}>{C.retry}</button>}
    </div>
  );
}

/** The foot for an agent's mockups: an answer sent from here goes to its chat, which is the screen below, alone or beside another. */
function Answer({ m, sessionId, storage }: { m: MockupsValue; sessionId: string; storage: Storage | undefined }) {
  const C = copy.mockups;
  const state = useMobile(m.store);
  const session = state.sessions.get(sessionId);
  const [text, setText] = useState(() => loadDraft(sessionId, storage));
  const [lost, setLost] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = '48px';
    el.style.height = `${Math.min(120, Math.max(48, el.scrollHeight + 2))}px`;
  }, [text]);
  const toChat = () => m.layers.leave();
  const decision = state.daemon?.taskAnswer ? askedBy(state.tasks.values(), sessionId)[0] : undefined;
  const composer = session && composerState(session, state.fresh ? 'ready' : 'pc_offline', false);
  // A request or a decision has its own answers, and an ended or a read-only session no field: the chat has them.
  if (!session || decision || session.readOnly || (state.fresh && !composer?.enabled)) {
    return <footer className="mk-foot"><button type="button" className={kitButtonClass({ className: 'mk-foot-button' })} onClick={toChat}>{session && waitsForYou(session, decision) ? C.answerInChat : C.toChat}</button></footer>;
  }
  const change = (t: string) => { setText(t); saveDraft(sessionId, t, storage); setLost(false); };
  const problem = replyProblem(text);
  const can = !!composer?.enabled && !!text.trim() && problem === null;
  const send = () => {
    if (!can) return;
    // Sent or not, the words stay in the chat's field until the agent took them.
    if (m.store.reply(sessionId, text.trim()) === null) { setLost(true); return; }
    toChat();
  };
  const label = waitsForYou(session) ? C.reply(session.name) : C.write(session.name);
  return (
    <footer className="mk-foot" data-field="">
      {(lost || problem) && <p role="alert">{problem === 'long' ? copy.thread.composer.tooLong(MESSAGE_MAX) : problem ? copy.thread.composer.untypable : C.notSent}</p>}
      <textarea ref={field} rows={1} aria-label={label} placeholder={composer?.enabled ? label : composer?.placeholder} disabled={!composer?.enabled} value={text} onChange={e => change(e.target.value)} enterKeyHint="send"
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
      <button type="button" aria-label={C.send} title={C.send} disabled={!can} onClick={send} className={iconButtonClass({ variant: 'primary', round: true, large: true })}><Icon name="arrowUp" /></button>
    </footer>
  );
}

/** A mockup over the whole app: live when it is a page, at a phone's or a computer's width; then an answer to its agent. */
export function Reader({ m, layer, storage }: { m: MockupsValue; layer: Extract<Layer, { kind: 'reader' }>; storage: Storage | undefined }) {
  const C = copy.mockups;
  const { items, index, sessionId } = layer;
  const item = items[index]!;
  const box = useRef<HTMLDivElement>(null);
  useDialog(box, () => m.layers.back(), 1);
  // The answer's field stays above the phone's keyboard.
  const visible = useVisible();
  const { fresh, sessions } = useMobile(m.store);
  const [wide, setWide] = useState(false);
  const [state, setState] = useState<State>(coming);
  const [tries, setTries] = useState(0);
  const layerNow = useRef(layer);
  layerNow.current = layer;
  useEffect(() => {
    const stop = new AbortController();
    setState(coming);
    const put = (s: State) => { if (!stop.signal.aborted) setState(s); };
    m.desk.open(layerNow.current.of, item, { signal: stop.signal, onProgress: (got, of) => put({ step: 'coming', got, of }) })
      .then(file => put({ step: 'here', file }), (e: unknown) => put({ step: 'failed', why: e instanceof MockupFailed ? e.reason : 'damaged' }));
    return () => stop.abort();
  }, [m, item, tries]);
  // Cut by the link, it opens by itself when the PC is back; a page already here needs the PC no more.
  const cut = state.step === 'failed' && state.why === 'offline';
  useEffect(() => { if (cut && fresh) setTries(n => n + 1); }, [cut, fresh]);

  const turn = (by: number) => m.layers.turn((index + by + items.length) % items.length);
  const who = byline(item, sessionId ? sessions.get(sessionId)?.name : undefined);
  const png = item.kind === 'png';
  const nav = (by: number, label: string, icon: 'back' | 'chevron') => <button type="button" aria-label={label} title={label} onClick={() => turn(by)} className={iconButtonClass({})}><Icon name={icon} /></button>;
  const onFailed = () => setState({ step: 'failed', why: 'frame' });
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label={item.title} tabIndex={-1} className="mk-over" style={visible ? { bottom: 'auto', top: visible.top, height: visible.height } : undefined}>
      <header className="mk-head">
        <button type="button" aria-label={C.close} title={C.close} onClick={() => m.layers.back()} className={iconButtonClass({})}><Icon name="close" /></button>
        <div aria-live="polite"><b>{item.title}</b><small>{[items.length > 1 ? C.place(index + 1, items.length) : '', who].filter(Boolean).join(', ')}</small></div>
        {items.length > 1 ? <>{nav(-1, C.previous, 'back')}{nav(1, C.next, 'chevron')}</> : <span className="w-11" />}
      </header>
      <div className="mk-width">
        <Segmented name="mockup-width" legend={png ? C.size : C.width} fit value={wide ? 'wide' : 'fit'} onChange={v => setWide(v === 'wide')}
          options={[{ value: 'fit', label: png ? C.fit : C.phone }, { value: 'wide', label: png ? C.enlarge : C.computer }]} />
      </div>
      <div className="mk-body">
        {state.step === 'coming' ? (
          <div className="mk-state">
            <p role="status">{C.opening}</p>
            <progress className="mk-progress" aria-label={C.opening} {...(state.of ? { value: state.got, max: state.of } : {})} />
            {state.of > 1024 * 1024 && <small>{C.progress(mb(state.got), mb(state.of))}</small>}
          </div>
        ) : state.step === 'failed' ? <Failed why={state.why} onRetry={() => setTries(n => n + 1)} />
          : state.file.kind === 'html' ? <Page key={`${item.key} ${tries}`} file={state.file} title={item.title} wide={wide} onFailed={onFailed} />
          : <Picture file={state.file} title={item.title} large={wide} onFailed={onFailed} />}
      </div>
      {sessionId
        ? <Answer m={m} sessionId={sessionId} storage={storage} />
        : <footer className="mk-foot"><button type="button" className={kitButtonClass({ className: 'mk-foot-button' })} onClick={() => m.layers.leave()}>{parseRoute(location.hash).name === 'ask' ? C.toAsk : C.toMission}</button></footer>}
    </div>,
    document.body
  );
}
