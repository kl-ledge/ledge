import { isBrowserCapture, remoteAddress, toolShortName, type AttachmentRef, type PhoneSession, type ThreadItem as PcItem } from '@ledge/protocol';
import { groupable, groupJobs, readCards, type ChatCard } from '@ledge/ui/thread/cards';
import { taskOf, type TaskNotice } from '@ledge/ui/thread/task';
import { copy } from '../copy';
import type { LinkState } from '../link/link';
import type { Op } from '../state/operations';
import { requestsOf, type InboxItem } from './requests';
import { clock, foldNotices, packetRaws, rigElement, type RigElement } from './rigThread';
import { closedHere, endedClock } from './sessionEnd';

export { MESSAGE_MAX } from '@ledge/protocol';

/** `sending`: on its way to the PC. `taken`: the terminal took it. `uncertain`: the link broke before the PC answered. */
export type Delivery = 'sending' | 'taken' | 'uncertain';

/** `cut`: the PC shortened that item. */
export type ThreadItem =
  | { key: string; kind: 'me'; text: string; at: string; delivery?: Delivery; fresh?: boolean; cut?: true;
    /** The images a prompt from the PC carried. */ images?: AttachmentRef[];
    /** The ids of the images of this phone's own instruction not yet shown by the PC. */ attachments?: string[];
    /** A slash command: drawn as one, not as talk. */ command?: true }
  | { key: string; kind: 'agent'; text: string; at: string; cut?: true }
  /** A command run in the agent's shell mode (« ! », docs/mockups/ledge-shell-mode-phone-tui.md §1): the PC's, with how it
   *  ran; or this phone's own on its way, without a status until the PC lists it. */
  | { key: string; kind: 'shell'; command: string; at: string; status?: ShellStatus; output?: string; stderr?: string; exitCode?: number; durationMs?: number;
    cut?: true; delivery?: Delivery; fresh?: boolean }
  /** A message from another agent, a decision or some work handed over, an automatic event, as every screen reads it
   *  (`@ledge/ui/thread/cards`): a bubble, a card or a line. */
  | { key: string; kind: 'card'; card: ChatCard; at: string; cut?: true }
  /** What this agent wrote to another one. */
  | { key: string; kind: 'sent'; to: string; text: string; at: string; failed?: true; /** Not gone yet; kept by the PC while `machine` cannot be reached. */ waits?: { machine?: string }; cut?: true }
  /** A `<task-notification>` that reading does not know: the card of its raw text. */
  | { key: string; kind: 'task'; task: TaskNotice; at: string; cut?: true }
  | { key: string; kind: 'event'; label: string; at: string }
  /** Images with nobody's words: what a tool returned, by its name, or what came with a card. */
  | { key: string; kind: 'capture'; label?: string; at: string; images: AttachmentRef[] }
  /** The tools the agent ran in a row, folded into one block (m2-sessions.html §3): « 4 outils · Read, Write, Edit, Bash ». */
  | { key: string; kind: 'tools'; at: string; tools: ToolLine[] }
  | { key: string; kind: 'awaiting'; item: InboxItem }
  /** The centred time before OpenRig's elements (the mockup's `.pt`). */
  | { key: string; kind: 'time'; label: string }
  | RigElement;

export type ShellStatus = Extract<PcItem, { kind: 'shell' }>['status'];

/** The command of an instruction that the agent runs in its shell mode: a text starting with « ! », on Claude Code or Codex
 *  (the harnesses that have one, as on Desktop); null for any other instruction. */
export function shellCommand(tool: string, text: string): string | null {
  const t = text.trim();
  return (tool === 'claude' || tool === 'codex') && t.startsWith('!') ? t.slice(1).trim() : null;
}

/** One tool of a folded block: its short name, what it ran on, and whether it is done, running or failed. */
export interface ToolLine { id: string; name: string; label: string; status: Extract<PcItem, { kind: 'tool' }>['status'] }

type Instruction = Op & { message: Extract<Op['message'], { type: 'session.reply' }> };

/** Two lists of attachment ids, in the same order. */
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((x, n) => x === b[n]);

/** The instructions this phone sent to the session (replies that answer no request), oldest first. */
export const messagesOf = (sessionId: string, ops: Record<string, Op>): Instruction[] =>
  Object.values(ops)
    .filter((o): o is Instruction => o.message.type === 'session.reply' && o.message.expect === null && o.message.id === sessionId)
    .sort((a, b) => a.at.localeCompare(b.at));

/** Whether one of this device's applied decisions answered that permission (a PC that does not say who decided). */
function decidedHere(item: Extract<PcItem, { kind: 'permission' }>, sessionId: string, ops: Record<string, Op>): boolean {
  return Object.values(ops).some(o => o.phase === 'applied' && o.message.type === 'session.decide' && o.message.id === sessionId
    && o.message.expect.text === item.text && o.message.decision === item.decision);
}

/** Who decided, as the thread says it: this device, another one by its name then, or the PC. `self`: this device's id. */
export function decidedFrom(item: Extract<PcItem, { kind: 'permission' }>, sessionId: string, ops: Record<string, Op>, self: string | null): string {
  const E = copy.thread.event;
  if (item.by?.kind === 'device') return item.by.id === self ? E.fromHere : E.fromDevice(item.by.name);
  if (item.by?.kind === 'pc') return E.fromPc;
  // A PC that does not say who: this device's own decisions are known, anything else is said to be the PC's.
  return decidedHere(item, sessionId, ops) ? E.fromHere : E.fromPc;
}

function eventLabel(item: Extract<PcItem, { kind: 'permission' }>, sessionId: string, ops: Record<string, Op>, self: string | null): string | null {
  const E = copy.thread.event;
  if (!item.decision) return null;
  if (item.auto) return E.autoDenied(item.tool, item.text);
  if (item.decision === 'unknown') return E.resolved;
  const from = decidedFrom(item, sessionId, ops, self);
  return item.decision === 'deny' ? E.deny(from) : E.accept(from);
}

/** What each item of the PC was read as. The thread renders at every age that moves and every row that comes; a text is read once. */
const readBefore = new WeakMap<PcItem, Map<string, ReturnType<typeof readCards>>>();
function cardsOf(item: PcItem, own: boolean, cut: boolean): ReturnType<typeof readCards> {
  let known = readBefore.get(item);
  if (!known) readBefore.set(item, known = new Map());
  const key = `${own}:${cut}`;
  if (!known.has(key)) known.set(key, readCards(own && item.kind === 'prompt' ? { ...item, typed: 'person' } : item, { cut }));
  return known.get(key)!;
}

/** Who a message went to, as the cards name a session: « Nova (PC) » on another machine, else its Ledge name when the phone knows it. */
function nameOf(to: string, peer: string | undefined, sessions: ReadonlyMap<string, PhoneSession>): string {
  const remote = remoteAddress(to);
  return remote ? `${remote.name} (${remote.machine})` : (peer && sessions.get(peer)?.name) || to;
}

/** Whether what the person typed is a slash command, by the rule the cards read it with. Such a command starts with its slash: no other text is read for it. */
const slashCommand = (text: string): boolean => text.trimStart().startsWith('/') && readCards({ kind: 'prompt', id: '', at: '', turn: 0, text, typed: 'person' })?.[0]?.type === 'command';

/** Commands that ended well, shown one right after the other, as one line that lists them. */
function joinJobs(list: ThreadItem[]): ThreadItem[] {
  const out: ThreadItem[] = [];
  let run: Extract<ThreadItem, { kind: 'card' }>[] = [];
  const flush = () => {
    if (run.length) out.push({ ...run[0]!, card: groupJobs(run.map(i => i.card).filter(groupable)) });
    run = [];
  };
  for (const i of list) {
    if (i.kind === 'card' && groupable(i.card)) run.push(i);
    else { flush(); out.push(i); }
  }
  flush();
  return out;
}

/** How long a taken instruction is said to be taken « à l’instant », and keeps the composer closed. */
export const TAKEN_WINDOW = 20_000;

/** How far the phone's clock may run ahead of the PC's: a row listed earlier than that before an instruction is not its own. */
const CLOCK_SLACK = 10_000;

/** Whether the PC's prompt is this phone's instruction: the same text but for the spaces around it, or its start when the PC shortened it. */
const sameText = (prompt: string, sent: string, shortened: boolean) => {
  const p = prompt.trim(), m = sent.trim();
  return p === m || (shortened && p.length > 0 && m.startsWith(p));
};

/**
 * The thread in the PC's order (a row updated in place keeps its place; the PC's rows are not sorted by time), what
 * this phone sent that the PC's thread does not show yet in its place in time, what is still on its way, then the
 * request still waiting. A taken instruction the PC never lists (a command such as `/new`, or a prompt that fell off its
 * window) goes once the PC lists something `TAKEN_WINDOW` past it: the PC moved on without it. One sent while the agent
 * worked stays, since a long turn goes on before the agent reads it, until the PC's list starts after it. A tool that returned images
 * shows as a capture; the others are folded, those in a row in one block; messages between agents, decisions and automatic events are the cards every
 * screen reads alike, those of OpenRig (the items that carry `rig`) keeping their own elements, each after its time; helpers are left to the terminal; a permission shows once decided. `sessions`: the phone's,
 * to name the seat an OpenRig block is from. `self`: this device's id, to tell its own decisions from another device's.
 */
export function threadItems(items: PcItem[], session: PhoneSession, ops: Record<string, Op>, now: number = Date.now(), cut: string[] = [], sessions: ReadonlyMap<string, PhoneSession> = new Map(), self: string | null = null): ThreadItem[] {
  let out: ThreadItem[] = [];
  const shortened = new Set(cut);
  const mark = (id: string) => shortened.has(id) ? { cut: true as const } : {};
  const mine = messagesOf(session.id, ops);
  // Each applied instruction is consumed by the first prompt of the same text the PC lists from its sending on, so it is never said
  // twice. The newest choose first: an old « Oui » whose prompt left the PC's window must not take the prompt of a later « Oui ».
  const claimed = new Set<string>();
  const shown = new Set<string>();
  for (const o of [...mine].reverse()) {
    if (o.phase !== 'applied') continue;
    const from = Date.parse(o.at) - CLOCK_SLACK;
    const free = (i: PcItem) => !claimed.has(i.id) && Date.parse(i.at) >= from;
    const ids = o.message.attachments ?? [];
    // A « ! » the PC ran never shows as a prompt but as its shell item: the one of the same command.
    const command = shellCommand(session.tool, o.message.text);
    const hit = command !== null
      ? items.find(i => i.kind === 'shell' && i.command.trim() === command && free(i))
      : items.find(i => i.kind === 'prompt' && sameText(i.text, o.message.text, shortened.has(i.id)) && free(i) && sameIds(i.images?.map(x => x.id) ?? [], ids));
    if (hit) { claimed.add(hit.id); shown.add(o.op); }
    // Several instructions waiting for the end of a turn may reach the agent as one prompt, a line each.
    else if (o.midTurn && items.some(i => i.kind === 'prompt' && Date.parse(i.at) >= Date.parse(o.at) && i.text.split('\n').some(l => l.trim() === o.message.text.trim()))) shown.add(o.op);
  }
  const packets = packetRaws(items);
  // The last time said before an OpenRig element, and the packet it opened: none once something else came in between.
  let lastTime: string | null = null, lastPacket: string | null = null;
  for (const i of items) {
    const rig = rigElement(i, sessions, shortened.has(i.id));
    if (rig) {
      const packet = (i.kind === 'received' || i.kind === 'sent' || i.kind === 'notice') ? i.rig?.packet?.id ?? null : null;
      const label = clock(rig.at);
      if (!(packet && packet === lastPacket) && label !== lastTime) out.push({ key: `time-${i.id}`, kind: 'time', label });
      lastTime = label; lastPacket = packet;
      if (packets.inPacket.has(i.id)) {
        const { raw: _own, ...rest } = rig as RigElement & { raw?: unknown };
        out.push(rest as RigElement);
        const row = packets.after.get(i.id);
        if (row) out.push(row);
      } else out.push(rig);
      continue;
    }
    // A tool with no image joins the block of the tools just before it; anything shown in between starts a new block.
    if (i.kind === 'tool' && !i.images?.length) {
      const line: ToolLine = { id: i.id, name: toolShortName(i.tool), label: i.label, status: i.status };
      const prev = out.at(-1);
      if (prev?.kind === 'tools') prev.tools.push(line);
      else out.push({ key: `tools-${i.id}`, kind: 'tools', at: i.at, tools: [line] });
      lastTime = null; lastPacket = null;
      continue;
    }
    const before = out.length;
    // What this phone sent is the person's, even on a PC that does not say who typed it.
    const cards = cardsOf(i, claimed.has(i.id), shortened.has(i.id));
    const command = cards?.[0]?.type === 'command';
    const task = i.kind === 'prompt' && i.typed !== 'person' && !claimed.has(i.id) ? taskOf(i.text) : null;
    // An older PC keeps a change of mode's own field to itself: its row's id tells it from Ledge's other notices.
    if (i.kind === 'notice' && (i.mode || i.id.startsWith('mode-'))) out.push({ key: i.id, kind: 'event', label: i.text, at: i.at });
    else if (cards && !command) {
      cards.forEach((card, n) => out.push({ key: n ? `${i.id}:${n}` : i.id, kind: 'card', card, at: i.at, ...mark(i.id) }));
      if (i.kind === 'prompt' && i.images?.length) out.push({ key: `${i.id}:images`, kind: 'capture', at: i.at, images: i.images });
    }
    else if (i.kind === 'sent' && !i.helperId) out.push({ key: i.id, kind: 'sent', to: nameOf(i.to, i.peer, sessions), text: i.text, at: i.at, ...(i.status === 'failed' ? { failed: true as const } : {}), ...(i.status === 'sending' ? { waits: i.held?.why === 'down' ? { machine: i.held.machine } : {} } : {}), ...mark(i.id) });
    else if (task) out.push({ key: i.id, kind: 'task', task, at: i.at, ...mark(i.id) });
    else if (i.kind === 'prompt') out.push({ key: i.id, kind: 'me', text: i.text, at: i.at, ...(i.images?.length ? { images: i.images } : {}), ...(claimed.has(i.id) ? { delivery: 'taken' as const } : {}), ...(command ? { command: true as const } : {}), ...mark(i.id) });
    else if (i.kind === 'reply') out.push({ key: i.id, kind: 'agent', text: i.text, at: i.at, ...mark(i.id) });
    else if (i.kind === 'shell') {
      const { command, status, output, stderr, exitCode, durationMs } = i;
      out.push({ key: i.id, kind: 'shell', command, at: i.at, status, ...(output !== undefined ? { output } : {}), ...(stderr !== undefined ? { stderr } : {}),
        ...(exitCode !== undefined ? { exitCode } : {}), ...(durationMs !== undefined ? { durationMs } : {}), ...mark(i.id) });
    }
    else if (i.kind === 'tool' && i.images?.length) out.push({ key: i.id, kind: 'capture', label: isBrowserCapture(i.tool) ? copy.thread.capture : toolShortName(i.tool), at: i.at, images: i.images });
    // « Rattacher à Ledge »: the dated line of the moment it came under Ledge (mockup s10 C).
    else if (i.kind === 'notice' && i.adopted) out.push({ key: i.id, kind: 'event', label: `${i.adopted === 'pane' ? copy.adopt.markPane : copy.adopt.markResume} · ${clock(i.at)}`, at: i.at });
    else if (i.kind === 'permission') {
      const label = eventLabel(i, session.id, ops, self);
      if (label) out.push({ key: i.id, kind: 'event', label, at: i.at });
    }
    if (out.length > before) { lastTime = null; lastPacket = null; }
  }
  out = joinJobs(foldNotices(out) as ThreadItem[]);
  const newest = Math.max(...items.map(i => Date.parse(i.at)));
  const oldest = Math.min(...items.map(i => Date.parse(i.at)));
  for (const o of mine) {
    const at = Date.parse(o.at);
    const past = o.midTurn ? at < oldest : newest - at > TAKEN_WINDOW;
    const command = shellCommand(session.tool, o.message.text);
    const base: Extract<ThreadItem, { kind: 'me' | 'shell' }> = command !== null ? { key: o.op, kind: 'shell', command, at: o.at }
      : { key: o.op, kind: 'me', text: o.message.text, at: o.at, ...(o.message.attachments?.length ? { attachments: o.message.attachments } : {}), ...(slashCommand(o.message.text) ? { command: true as const } : {}) };
    if (o.phase === 'sending') out.push({ ...base, delivery: 'sending' });
    // One of unknown outcome keeps its place in time as well: at the foot it would hide the answers that came since.
    else if (o.phase === 'uncertain' ? items.length === 0 || at >= oldest : o.phase === 'applied' && !shown.has(o.op) && !past) {
      // Before the first of the PC's rows that came after it (a live one stays last: it is the newest).
      const next = out.findIndex(i => i.kind !== 'awaiting' && i.kind !== 'time' && !((i.kind === 'me' || i.kind === 'shell') && i.delivery && i.delivery !== 'taken') && Date.parse(i.at) > at);
      // never between an OpenRig element and its time
      const place = next < 0 ? out.length : next > 0 && out[next - 1]!.kind === 'time' ? next - 1 : next;
      out.splice(place, 0, o.phase === 'uncertain' ? { ...base, delivery: 'uncertain' } : { ...base, delivery: 'taken', ...(now - at < TAKEN_WINDOW ? { fresh: true } : {}) });
    }
  }
  // This phone's close, at the moment the session ended: last, since nothing comes after an end.
  if (session.exitedAt && closedHere(session, ops)) out.push({ key: `closed-${session.exitedAt}`, kind: 'event', label: copy.sessionEnd.closedHere(endedClock(session.exitedAt)), at: session.exitedAt });
  const awaiting = requestsOf([session])[0];
  if (awaiting) out.push({ key: `awaiting-${awaiting.key}`, kind: 'awaiting', item: awaiting });
  return out;
}

export interface Composer {
  enabled: boolean;
  placeholder: string;
  status: { tone: 'ok' | 'info' | 'approval' | 'attention' | 'muted'; label: string };
}

const C = copy.thread.composer;

/**
 * Whether the person may write to this agent now, and what the composer says about why not. An agent at work takes an
 * instruction as on the desktop: it is typed into its terminal at once, and the agent reads it when it can.
 */
export function composerState(session: PhoneSession, link: LinkState, sending: boolean): Composer {
  const off = (placeholder: string, tone: Composer['status']['tone'], label: string): Composer => ({ enabled: false, placeholder, status: { tone, label } });
  if (link === 'handshaking') return off(C.placeholder.connecting, 'muted', C.status.connecting);
  if (link !== 'ready') return off(C.placeholder.offline, 'muted', C.status.offline);
  if (session.state === 'exited' || session.state === 'error') return off(C.placeholder.ended, 'muted', C.status.ended);
  // As on the desktop: an accord waits in red, a question in amber.
  if (session.pending || session.state === 'waiting_permission' || session.state === 'waiting_input') {
    const question = session.pending ? session.pending.kind === 'question' : session.state === 'waiting_input';
    return off(C.placeholder.awaiting, question ? 'attention' : 'approval', C.status.awaiting);
  }
  if (session.state === 'starting') return off(C.placeholder.starting, 'info', C.status.starting);
  if (sending) return off(C.placeholder.idle(session.name), 'info', C.status.sending);
  const status = session.state === 'working' ? { tone: 'info' as const, label: C.status.working } : { tone: 'ok' as const, label: C.status.idle };
  return { enabled: true, placeholder: C.placeholder.idle(session.name), status };
}
