import { memo, type CSSProperties, type FocusEvent, type JSX, type MouseEvent, type PointerEvent } from 'react';
import type { Helper, Session } from '@ledge/protocol';
import { ProviderLogo, providerOf } from '@ledge/ui/logos/ProviderLogo';
import { mascotOf, usePack } from '@ledge/ui/pack';
import { Icon } from '@ledge/ui/ui/icons';
import { SessionName } from '@ledge/ui/ui/SessionName';
import { useI18n } from '../../i18n/lang';
import { cls } from '../../shell/cls';
import { SHELL_ICONS } from '../../shell/icons';
import { helperState, sheetState } from '../layout';
import type { BoardState } from './model';
import { MOON_MAX, moonsOf, radiusOf } from './moons';

/** A helper's state on its moon: a sign for what is not plain work, so that no colour is alone to tell it. */
const MOON_SIGN: Partial<Record<BoardState, string>> = { approval: '!', question: '?', error: '×' };
/** The logo against its circle's radius. */
const LOGO = 1.02;

/** What a press, a hover or a menu does; one object for the board's whole life, so that it never makes an agent draw again. */
export interface AgentApi {
  toggle(id: string): void;
  /** Ctrl or ⌘ + click, as on a session of the sidebar: its page in a tab, on the right. */
  beside(id: string): void;
  helper(id: string, helper: string): void;
  menu(id: string, e: MouseEvent<HTMLElement>): void;
  press(id: string, e: PointerEvent<HTMLElement>): void;
  hover(id: string | null): void;
  focus(id: string, e: FocusEvent<HTMLElement>): void;
  blur(): void;
}

/** Everything drawn, as plain values: an agent whose message, date or neighbour changed is not drawn again. */
export interface AgentNodeProps {
  id: string; /** What outlives a relay. */ seat: string; name: string; label: string | undefined; tool: Session['tool'];
  state: BoardState;
  /** What waits for the user, whatever the agent does meanwhile. */
  badge: 'approval' | 'question' | null;
  topic: string | null;
  /** From afar, how wide its one line may be, in pixels of the label: 0 when it has no room, null when it takes its usual lines. */
  room: number | null;
  /** What it does, or since when it is free. */
  line: string | null;
  /** At work only through a script its turn left running. */
  script: boolean;
  helpers: readonly Helper[];
  /** The circle's centre, in its zone. */
  x: number; y: number;
  selected: boolean; dim: boolean; carried: boolean; menuOpen: boolean;
  api: AgentApi;
}

const sameHelper = (a: Helper, b: Helper | undefined): boolean => a.id === b?.id && a.state === b.state && a.kind === b.kind && a.task === b.task;
const sameLook = (a: AgentNodeProps, b: AgentNodeProps): boolean => (Object.keys(b) as (keyof AgentNodeProps)[]).every(k =>
  k === 'helpers' ? a.helpers.length === b.helpers.length && a.helpers.every((h, i) => sameHelper(h, b.helpers[i])) : a[k] === b[k]);

/** French puts a space before these marks: a line must not start with one. */
const together = (text: string): string => text.replace(/ (?=[:;?!»])/g, '\u00a0');

/** An agent: its provider's logo in a circle (or the pack's mascot), its name, its task, what it does, and its helpers beside it. */
export const AgentNode = memo(function AgentNode(p: AgentNodeProps): JSX.Element {
  const { t } = useI18n();
  const { id, state, badge, topic, room, api } = p;
  const r = radiusOf(state);
  const pet = mascotOf(usePack(), p.tool, id, state === 'work');
  // An error and what waits for the user stand out in a tag; the state is said in words in every case.
  const tag = badge ?? (state === 'error' ? 'error' : null);
  // As it is read on the board: the name shown, the state, what else is asked, what it does.
  const shown = p.label ? `${p.label} (${p.name})` : p.name;
  const word = (state === 'free' || p.script) && p.line ? p.line : t.board.state[state];
  const spoken = [shown, word, badge !== null && badge !== state ? t.board.state[badge] : null, p.line === word ? null : p.line, topic].filter(Boolean).join(', ');
  return (
    <div className={cls('board-agent', `is-${state}`, p.script && 'is-script', p.selected && 'sel', p.dim && 'dim', p.carried && 'carried')} data-seat={p.seat} style={{ left: p.x, top: p.y - r }}>
      <button type="button" data-agent={id} aria-label={spoken} aria-haspopup="dialog" aria-expanded={p.selected} title={topic ?? undefined}
        onClick={e => { if (e.ctrlKey || e.metaKey) api.beside(id); else api.toggle(id); }} onContextMenu={e => api.menu(id, e)} onPointerDown={e => api.press(id, e)}
        onPointerEnter={e => { if (e.pointerType !== 'touch') api.hover(id); }} onPointerLeave={() => api.hover(null)}
        onFocus={e => api.focus(id, e)} onBlur={() => api.blur()} className={cls(p.menuOpen && 'menu-open')}>
        <span className={cls('board-ring', pet !== null && 'pet-on')} style={{ width: r * 2, height: r * 2 }}>
          {pet ? <img className="board-pet" src={pet} alt="" draggable={false} /> : <ProviderLogo provider={providerOf(p.tool)} size={Math.round(r * LOGO)} />}
          {p.script && <i><Icon d={SHELL_ICONS.terminal} size={15} /></i>}
        </span>
        <span className="board-label">
          <b><SessionName session={{ name: p.name, label: p.label }} /></b>
          {topic && room !== 0 && <span className="board-topic" style={room === null ? undefined : { maxWidth: room }}>{together(topic)}</span>}
          {p.line && <span className="board-line">{p.line}</span>}
          {tag && <span className={`board-badge is-${tag}`}>{t.board.state[tag]}</span>}
        </span>
      </button>
      {p.helpers.length > 0 && <Moons parent={id} parentName={p.name} tool={p.tool} helpers={p.helpers} r={r} api={api} />}
    </div>
  );
}, sameLook);

/** The helpers at work, as small moons over their parent. */
function Moons({ parent, parentName, tool, helpers, r, api }: { parent: string; parentName: string; tool: Session['tool']; helpers: readonly Helper[]; r: number; api: AgentApi }): JSX.Element {
  const { t } = useI18n();
  const more = helpers.length > MOON_MAX ? helpers.length - (MOON_MAX - 1) : 0;
  const shown = more > 0 ? helpers.slice(0, MOON_MAX - 1) : helpers;
  const spots = moonsOf(helpers.length, r);
  const at = (i: number): CSSProperties => ({ left: `calc(50% + ${spots[i]!.x}px)`, top: r + spots[i]!.y });
  return <>
    {shown.map((h, i) => {
      const drawn = sheetState(helperState(h)), state = drawn === 'working' ? 'work' : drawn === 'done' ? 'free' : drawn;
      return (
        <button key={h.id} type="button" className={`board-moon is-${state}`} style={at(i)} title={`${h.task}, ${t.board.state[state]}`}
          aria-label={`${t.atelier.helperSeat(h.kind, parentName, h.task)}, ${t.board.state[state]}`} onClick={() => api.helper(parent, h.id)}>
          <ProviderLogo provider={providerOf(tool)} size={14} />{MOON_SIGN[state] && <i aria-hidden="true">{MOON_SIGN[state]}</i>}
        </button>
      );
    })}
    {more > 0 && <span className="board-moon more" style={at(MOON_MAX - 1)} title={helpers.slice(MOON_MAX - 1).map(h => h.task).join('\n')}>+{more}</span>}
  </>;
}
