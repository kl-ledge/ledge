import { lastQuestion, PHONE_ASKS_MAX, PHONE_TAIL_MAX, TOOL_TEXT_MAX, type PhoneSession, type PhoneTask } from '@ledge/protocol';
import { copy } from '../copy';
import { firstLine } from '../model/requests';
import { restingScripts } from '../model/scripts';
import { endedAtLabel } from '../model/sessionEnd';

/*
 * How an agent stands, and the words that say it: the home's rows today, the chat's head and the Atelier's agents after it.
 * An agent waits on the person when a request is up, when it put a decision to Ledge, or when its last reply ends with a question.
 */

export type Standing = 'waiting' | 'working' | 'error' | 'free' | 'ended';
/** What a waiting agent waits for: a permission (or a plan) in coral, a question in yellow. */
export type WaitTone = 'permission' | 'ask';
export interface Doing { verb: string; detail: string }
export interface AgentView {
  standing: Standing;
  tone?: WaitTone;
  /** What it waits for, else its last words; '' when it has said nothing yet. */
  text: string;
  /** At work: what it does now. */
  doing?: Doing;
  /** At work by a script alone, its turn over: the newest one it left running, and how many others. It can be written to. */
  script?: { label: string; others: number };
  /** Since when it stands so, as far as the PC says: its last activity, its end, when it put its decision or launched its script. */
  since: string;
}

/** The order inside a project: who waits, who works, who is free or in error, then the ended ones. */
export const RANK: Record<Standing, number> = { waiting: 0, working: 1, error: 2, free: 2, ended: 3 };

/** The question its last reply ends with, while nothing has moved since. */
export const askedInWords = (s: PhoneSession): string | undefined => (s.state === 'working' || s.state === 'exited' ? undefined : s.asks?.text);

const EDITS: ReadonlySet<string> = new Set(['Edit', 'MultiEdit', 'NotebookEdit', 'apply_patch', 'edit']);
const CREATES: ReadonlySet<string> = new Set(['Write', 'write']);
const READS: ReadonlySet<string> = new Set(['Read', 'read']);
const SEARCHES: ReadonlySet<string> = new Set(['Grep', 'Glob', 'LS', 'WebFetch', 'WebSearch', 'grep', 'glob', 'find', 'web_search']);
const AGENTS: ReadonlySet<string> = new Set(['Agent', 'Task', 'task']);

/** A label that is a command line, not a sentence: nothing to show a person. A sentence starts with a capital and holds no `=` in its first word; a
 *  PowerShell command starts with one too (`Get-ChildItem`), and an option or a backslash is never in a sentence. */
export function isCommand(tool: string, label: string): boolean {
  const first = label.trim().split(/\s/)[0] ?? '';
  if (/^\p{Lu}[\p{L}\d]*-\p{Lu}[\p{L}\d]*$/u.test(first) || /\s--?[A-Za-z]/.test(label) || label.includes('\\')) return true;
  return first === '' || label.trim() === tool || /^[[{]/.test(first) || first.includes('=') || !/^\p{Lu}/u.test(first);
}

/** « Edit src/a.ts » and « /w/shop/src/a.ts » both name `a.ts`. */
const files = (tool: string, label: string): string => {
  const rest = label.startsWith(`${tool} `) ? label.slice(tool.length + 1) : label;
  return /^[[{]/.test(rest.trim()) ? '' : rest.split(', ').map(f => f.trim().split(/[\\/]/).filter(Boolean).pop() ?? '').filter(Boolean).join(', ');
};
const words = (label: string): string => (/^[[{]/.test(label.trim()) ? '' : firstLine(label));

/** A tool call in words: its verb, and what it is about when that can be read. */
export function toolWords(tool: string, label: string): Doing {
  const V = copy.home.verb;
  if (EDITS.has(tool)) return { verb: V.edit, detail: files(tool, label) };
  if (CREATES.has(tool)) return { verb: V.create, detail: files(tool, label) };
  if (READS.has(tool)) return { verb: V.read, detail: files(tool, label) };
  if (SEARCHES.has(tool)) return { verb: V.search, detail: words(label) };
  if (tool === 'SendMessage') return { verb: V.message, detail: words(label) };
  if (AGENTS.has(tool)) return { verb: V.agent, detail: words(label) };
  return { verb: V.command, detail: isCommand(tool, label) ? '' : firstLine(label) };
}

/** What an agent at work does now; between two tools, « Réfléchit ». */
export const doingOf = (s: Pick<PhoneSession, 'doing'>): Doing => (s.doing ? toolWords(s.doing.tool, s.doing.label) : { verb: copy.home.thinking, detail: '' });

const ITEM = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
/** A line all in bold, with no full stop: a title, unless the reply holds nothing else. */
const BOLD = /^\*\*[^*]*[^*.!?…]\*\*:?$/;
/** What says nothing by itself: a title, a rule, a quotation, a row of a table. */
const NO_PROSE = [/^#{1,6}\s/, /^[-*_=\s]{3,}$/, /^>/, /^\|/, /\|$/, /\s\|\s/];
const FENCE = /^\s*(?:```|~~~)/;
/** Between two sentences; not after an abbreviation (`p.`, `ex.`, `M.`, `env.`, `e.g.`, `i.e.`). */
const BETWEEN = /(?<=[.!?…][)»"]*)(?<!(?:^|[\s(«"'’])(?:[Pp]|[Ee]x|M|[Ee]nv|e\.g|i\.e)\.)\s+(?=[^\s?!»:;])/;
const plain = (text: string): string => text.replace(/!\[[^\]]*\]\([^)]*\)\s*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').trim();

/** The sentences of a reply's prose, without its Markdown marks: a line that only wraps one is joined to it. With no prose, its
 *  last bold line. `inCode`: the text starts inside a block of code. */
function sentences(text: string, inCode = false): string[] {
  const blocks: string[] = [];
  let bold = '';
  let open = false;
  let code = inCode;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (FENCE.test(line)) { code = !code; open = false; continue; }
    if (code) continue;
    if (BOLD.test(line)) { bold = line; open = false; continue; }
    if (line === '' || NO_PROSE.some(r => r.test(line))) { open = false; continue; }
    const bare = line.replace(ITEM, '');
    if (open && bare === line) blocks[blocks.length - 1] += ` ${bare}`; else blocks.push(bare);
    open = true;
  }
  const said = blocks.flatMap(b => plain(b).split(BETWEEN)).filter(Boolean);
  return said.length || !bold ? said : [plain(bold)];
}

/** Without the sentences that only announce what follows (« Voici le détail : »), when there are others. */
const telling = (all: string[]): string[] => { const said = all.filter(s => !s.endsWith(':')); return said.length ? said : all; };

/**
 * The last sentence of a reply that says something, for a row with room for a line or two; '' when it has none. One of a word or
 * two (« Voilà ! ») brings the one before. A reply the PC cut is read from its `tail`; without one (an older PC), or when that says
 * nothing, its first sentence: one from its middle would say less.
 */
export function lastWords({ text, tail }: Pick<NonNullable<PhoneSession['lastReply']>, 'text' | 'tail'>): string {
  const cut = tail !== undefined || text.length >= TOOL_TEXT_MAX - 1;
  // An odd number of fences: the tail starts inside a block of code.
  const end = tail === undefined ? (cut ? [] : telling(sentences(text))) : telling(sentences(tail, tail.split('\n').filter(l => FENCE.test(l)).length % 2 === 1));
  // One sentence that fills the tail started before it.
  if (cut && (end.length === 0 || (end.length === 1 && tail!.length >= PHONE_TAIL_MAX - 1))) return telling(sentences(text))[0] ?? '';
  const last = end.at(-1) ?? '';
  const before = end.at(-2);
  return before && last.split(/\s+/).filter(w => /[\p{L}\d]/u.test(w)).length < 3 ? `${before} ${last}` : last;
}

/** A request's question alone: a form's first one, else the one its text ends with, else the last it holds, else its first line. */
function questionOf(p: NonNullable<PhoneSession['pending']>): string {
  const text = p.questions?.[0]?.question ?? p.text;
  return lastQuestion(text, PHONE_ASKS_MAX) ?? sentences(text).filter(s => s.includes('?')).at(-1) ?? plain(firstLine(text));
}

function waitOf(s: PhoneSession, decision: PhoneTask | undefined): { tone: WaitTone; text: string; since?: string } | null {
  const H = copy.home;
  const p = s.pending;
  if (p) {
    if (p.kind === 'question' || p.mcp) return { tone: 'ask', text: questionOf(p) || H.question };
    if (p.kind === 'plan') return { tone: 'permission', text: copy.cards.plan };
    if (p.kind === 'diff') return { tone: 'permission', text: copy.cards.diff(firstLine(p.text)).trim() };
    // Without the agent's tool (an older PC), the text may be a command line: it is not quoted.
    const { verb, detail } = toolWords(p.tool ?? '', p.text);
    const onFile = p.tool !== undefined && (EDITS.has(p.tool) || CREATES.has(p.tool) || READS.has(p.tool));
    return { tone: 'permission', text: H.permissionFor(!detail ? verb : onFile ? H.on(verb, detail) : detail) };
  }
  if (s.state === 'waiting_permission') return { tone: 'permission', text: H.permission };
  if (s.state === 'waiting_input') return { tone: 'ask', text: H.question };
  if (decision) return { tone: 'ask', text: decision.title, since: decision.at };
  const asked = askedInWords(s);
  return asked === undefined ? null : { tone: 'ask', text: asked };
}

/** An agent as its row shows it. `decision`: the one it put to Ledge that is still open. */
export function viewOf(s: PhoneSession, now: number, decision?: PhoneTask): AgentView {
  const H = copy.home;
  const since = s.lastActivityAt;
  const wait = waitOf(s, decision);
  if (wait) return { standing: 'waiting', since, ...wait };
  const last = s.lastReply ? lastWords(s.lastReply) : '';
  switch (s.state) {
    case 'working': return { standing: 'working', text: last, doing: doingOf(s), since };
    case 'exited': return { standing: 'ended', text: s.exitedAt ? H.ended(endedAtLabel(s.exitedAt, now)) : H.endedPlain, since: s.exitedAt ?? since };
    case 'error': return { standing: 'error', text: H.state.error, since };
    default: {
      const [script, ...others] = restingScripts(s);
      if (script) return { standing: 'working', text: last, script: { label: script.label, others: others.length }, since: script.since };
      return { standing: 'free', text: last || H.state.free, since };
    }
  }
}

/** Its state in a word or two. */
export const stateOf = (v: Pick<AgentView, 'standing' | 'script'>): string => (v.script ? copy.home.scripts.running : copy.home.state[v.standing]);

/** Whether the person is waited for. */
export const waitsForYou = (s: PhoneSession, decision?: PhoneTask): boolean => waitOf(s, decision) !== null;
