import { useId, useMemo, useState } from 'react';
import type { PhonePairMessage, PhonePairTask } from '@ledge/protocol';
import { parseReply } from '@ledge/ui/reply/parse';
import { clock } from '../clock';
import { copy } from '../copy';
import { ageLabel } from '../model/requests';
import { href } from '../router';
import type { PairRead, PairsStore } from '../state/pairs';
import { Button, buttonClass, IconButton } from '../ui/Button';
import { Sheet } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { ReplyView } from '../ui/ReplyView';
import { Segmented } from '../ui/Segmented';
import { useWide } from '../ui/layout';
import { useNow } from '../useNow';
import { chatRoute } from './Zone';

export interface Who { id: string; name: string }
/** The pair on screen: its two agents, what of them is shown, and the task opened over it. */
export interface PairView { a: Who; b: Who; tab: 'messages' | 'tasks'; task: string | null }

const Said = ({ text }: { text: string }) => { const doc = useMemo(() => parseReply(text), [text]); return <ReplyView doc={doc} />; };

/** « 14:02 » today, else its day and its time. */
function when(iso: string, now: number): string {
  const at = new Date(iso);
  return at.toDateString() === new Date(now).toDateString() ? clock(iso) : `${at.toLocaleDateString(document.documentElement.lang || 'fr', { day: 'numeric', month: 'short' })}, ${clock(iso)}`;
}
/** About four lines of a phone: past it, a message is folded. */
const LONG = 170, LINES = 4;

function Message({ m, name, now }: { m: PhonePairMessage; name: string; now: number }) {
  const P = copy.pairs.pair, [open, setOpen] = useState(false);
  const long = m.text.length > LONG || m.text.split('\n').length > LINES, at = when(m.at, now);
  return (
    <article className="pair-message">
      <p className="flex items-baseline gap-2"><b className="font-semibold">{name}</b><time dateTime={m.at} className="text-small text-muted">{at}</time></p>
      {m.summary && <p className="font-semibold">{m.summary}</p>}
      <div className="[overflow-wrap:anywhere]" data-folded={long && !open ? '' : undefined}><Said text={m.text} /></div>
      {m.cut && (open || !long) && <p className="text-small text-muted">{P.cut}</p>}
      {long && <button type="button" aria-expanded={open} aria-label={open ? P.foldOf(name, at) : P.readOf(name, at)} onClick={() => setOpen(o => !o)} className="pair-more">{open ? P.fold : P.read}</button>}
    </article>
  );
}

const over = (t: PhonePairTask) => t.state !== 'open' && t.state !== 'taken';
/** Up to this many ended tasks are all shown; past it, the last three. */
const OVER_MAX = 4, OVER_SHOWN = 3;

function Tasks({ tasks, now, onTask }: { tasks: readonly PhonePairTask[]; now: number; onTask: (id: string) => void }) {
  const T = copy.pairs.task, [all, setAll] = useState(false);
  const sections = ([['taken', t => t.state === 'taken'], ['open', t => t.state === 'open'], ['over', over]] as [keyof typeof T.sections, (t: PhonePairTask) => boolean][])
    .map(([id, mine]) => ({ id, list: tasks.filter(mine).sort((x, y) => (x.updatedAt < y.updatedAt ? 1 : -1)) })).filter(s => s.list.length > 0);
  if (!sections.length) return <p className="px-5 py-6 text-body text-muted">{copy.pairs.pair.noTask}</p>;
  return sections.map(({ id, list }) => {
    const folded = id === 'over' && !all && list.length > OVER_MAX;
    return (
      <section key={id}>
        <h3 className="flex items-center gap-2 px-5 pt-4 pb-1.5 text-body font-semibold">{T.sections[id]}<span className="font-normal text-muted">{list.length}</span></h3>
        {(folded ? list.slice(0, OVER_SHOWN) : list).map(t => (
          <button key={t.id} type="button" className="pair-task" data-state={t.state} onClick={() => onTask(t.id)}>
            <span className="line-clamp-2 text-base leading-[23px] font-semibold">{t.title}</span>
            <span className="mt-1 flex gap-2 text-small text-muted"><em>{T.state[t.state]}</em><span className="min-w-0 [overflow-wrap:anywhere]">{T.way(t.giverName, t.ownerName)}</span><span className="ml-auto flex-none">{ageLabel(t.updatedAt, now)}</span></span>
          </button>
        ))}
        {folded && <button type="button" onClick={() => setAll(true)} className="flex min-h-12 w-full items-center gap-2 px-5 text-body font-semibold text-muted">{T.all(list.length)}<Icon name="down" className="size-[18px]" /></button>}
      </section>
    );
  });
}

/** What two agents said to each other, and the tasks between them: a sheet's content on a phone, the side panel's on a tablet. */
export function Pair({ pairs, view, read, nameOf, offline, titleId, onTab, onTask, onClose }: {
  pairs: PairsStore | null; view: PairView; /** What the PC said of them; who shows the pair keeps it read. */ read: PairRead | undefined;
  /** The name of an agent the phone knows. */ nameOf: (id: string) => string | undefined; offline: boolean; titleId: string; onTab: (t: PairView['tab']) => void; onTask: (id: string) => void; onClose: () => void;
}) {
  const { a, b, tab } = view, P = copy.pairs.pair, now = useNow(), group = useId();
  const data = read?.data;
  // One the phone does not know is on the side its reader is not; an id is never shown.
  const author = (m: PhonePairMessage) => (m.from === a.id ? a.name : m.from === b.id ? b.name : nameOf(m.from) ?? (m.to === a.id ? b.name : m.to === b.id ? a.name : P.someone));
  const count = (n: number | undefined) => (n === undefined ? '' : String(n));
  const failed = read?.error === 'unknown_session' ? P.gone : P.failed;
  return (
    <>
      <header className="flex flex-none items-center gap-2 pr-2 pl-5 tablet:pt-3">
        <h2 id={titleId} className="min-w-0 flex-1 text-title font-semibold text-balance [overflow-wrap:anywhere]">{P.title(a.name, b.name)}</h2>
        <IconButton label={P.close} onClick={onClose}><Icon name="close" /></IconButton>
      </header>
      <div className="pair-tabs flex-none px-5 pt-1 pb-2.5">
        <Segmented fit name={group} legend={P.view} value={tab} onChange={onTab} options={[{ value: 'messages', label: P.messages(count(data?.messages.length)) }, { value: 'tasks', label: P.tasks(count(data?.tasks.length)) }]} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6" aria-busy={read?.loading || undefined}>
        {offline && data && <p role="status" className="px-5 pb-2 text-small text-attention">{P.stale}</p>}
        {!offline && read?.error && (
          <div role="alert" className="flex items-center gap-3 px-5 py-3 text-body">
            <p className="min-w-0 flex-1">{failed}</p>
            {read.error !== 'unknown_session' && <Button size="sm" onClick={() => pairs?.retry(a.id, b.id)}>{P.retry}</Button>}
          </div>
        )}
        {!data && (offline || !read?.error) && <p role="status" className="px-5 py-6 text-body text-muted">{offline ? P.offline : P.loading}</p>}
        {data && tab === 'messages' && (data.messages.length > 0
          ? <div className="flex flex-col gap-2.5 px-4">{data.messages.map(m => <Message key={m.id} m={m} name={author(m)} now={now} />)}</div>
          : <div className="px-5 py-6 text-body"><p>{P.empty(a.name, b.name)}</p><p className="mt-1 text-muted">{P.emptyHint}</p></div>)}
        {data && tab === 'tasks' && <Tasks tasks={data.tasks} now={now} onTask={onTask} />}
        {data?.more && <p className="px-5 pt-3 text-small text-muted">{P.more}</p>}
      </div>
    </>
  );
}

/** A task between the two: its state, what was asked, how it ended, what happened, and the way to either chat. */
export function TaskSheet({ task: t, onClose, onChat }: { task: PhonePairTask; onClose: () => void; /** A chat is opened: the pair closes. */ onChat: () => void }) {
  const T = copy.pairs.task, now = useNow(), titleId = useId(), wide = useWide();
  const part = (title: string, text: string) => <section><h3 className="mb-1.5 text-body font-semibold text-muted">{title}</h3><div className="text-base leading-[25px] [overflow-wrap:anywhere]"><Said text={text} /></div></section>;
  return (
    <Sheet labelledBy={titleId} onClose={onClose}>
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="pair-state text-small" data-state={t.state}><em>{T.state[t.state]}</em>, {ageLabel(t.updatedAt, now)}</p>
          <h2 id={titleId} className="text-title font-semibold [overflow-wrap:anywhere]">{t.title}</h2>
          <p className="text-small text-muted">{T.from(t.giverName, t.ownerName)}</p>
        </div>
        <IconButton label={T.close} onClick={onClose} className="-mr-3"><Icon name="close" /></IconButton>
      </header>
      <div className="-mx-5 flex max-h-[52dvh] min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5">
        {t.result && part(t.state === 'refused' ? T.reason : T.result, t.result)}
        {t.text && part(T.request, t.text)}
        {t.cut && <p className="text-small text-muted">{copy.pairs.pair.cut}</p>}
        {t.log.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-body font-semibold text-muted">{T.log}</h3>
            <ol className="grid gap-[7px] text-body">{t.log.map((e, i) => <li key={i}><time dateTime={e.at} className="mr-2.5 text-small text-muted">{when(e.at, now)}</time>{(e.op && T.did[e.op]) ?? T.changed} <span className="text-muted">{T.by(e.by)}</span></li>)}</ol>
          </section>
        )}
      </div>
      <footer className="flex gap-2.5">
        {([[t.giver, t.giverName, 'outline'], [t.owner, t.ownerName, 'primary']] as const).map(([id, name, variant]) => (
          <a key={id} href={href(chatRoute(id, wide))} onClick={onChat} className={buttonClass({ variant, className: 'min-w-0 flex-1' })}><span className="min-w-0 text-balance [overflow-wrap:anywhere]">{T.chat(name)}</span></a>
        ))}
      </footer>
    </Sheet>
  );
}
