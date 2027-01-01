/* What a thread item that is not plain talk is: a message from another agent, a decision or some work handed over, an
   automatic event (docs/mockups/chat-cards). Read here once for every screen, from the text as it reached the agent, so a
   recorded conversation or an older daemon shows the same cards. No React and no visible text: `cardFace.ts` words them.

   Two rules hold everywhere. Only a prompt that is a frame from end to end, as Ledge, Claude Code or OpenRig writes it, is
   read: words around it, or a `<` inside a body Ledge would have escaped, make it the person's own text (`null`, drawn as
   today). And what was read never carries a tag, nor a command meant for the agent. */
import { pastedParts, type ThreadItem } from '@ledge/protocol';

/** What a card opens: the routine by its name (the thread's own machine holds it), the task by its id, the PR by its reference. */
export type CardTarget = { kind: 'routine'; name: string } | { kind: 'task'; id: string } | { kind: 'pr'; ref: string; url?: string };

/** Someone talks. */
export type BubbleCard =
  /** Another agent's message. `to`: the sessions it went to, when several; `toProject`: a whole project. `cut`: only its start was typed. */
  | { shape: 'bubble'; type: 'message'; from: string; to?: string[]; toProject?: string; text: string; id?: string; cut?: true }
  /** The person's own message to a project or to several sessions. */
  | { shape: 'bubble'; type: 'broadcast'; to?: string[]; toProject?: string; text: string }
  /** A slash command the person typed. */
  | { shape: 'bubble'; type: 'command'; text: string };

/** A decision or some work handed over. `by` left out: the agent whose thread this is. */
export type DecisionCard =
  | { shape: 'card'; type: 'routineAnswer'; name: string; answer: 'approved' | 'refused'; change: boolean;
      /** The hours, the days as the daemon wrote them (French), or the whole schedule when it is not a list of hours. */
      hours?: string[]; days?: string; when?: string; opens?: CardTarget }
  | { shape: 'card'; type: 'taskGiven'; title: string; by?: string; to?: string; note?: string; opens?: CardTarget }
  | { shape: 'card'; type: 'taskDone'; title: string; by?: string; result?: string; cut?: true; opens?: CardTarget }
  | { shape: 'card'; type: 'taskRefused' | 'taskCancelled'; title: string; by?: string; reason?: string; opens?: CardTarget }
  | { shape: 'card'; type: 'taskPassed'; title: string; by?: string; to: string; note?: string; opens?: CardTarget }
  /** The person's answer to a decision this agent put to them. */
  | { shape: 'card'; type: 'answered'; title: string; answer?: string; cut?: true; opens?: CardTarget }
  | { shape: 'card'; type: 'prGiven'; ref: string; title: string; order?: string; opens?: CardTarget }
  | { shape: 'card'; type: 'handover'; percent?: number }
  /** The first instruction of a session that takes over from another. */
  | { shape: 'card'; type: 'relief'; of: string; report: string }
  /** The first instruction of a session launched with a role: only when the daemon says so. */
  | { shape: 'card'; type: 'brief'; role: string; lead?: string; text?: string };

export type JobState = 'done' | 'failed' | 'stopped' | 'waiting' | 'event' | 'ended' | 'other';
export type JobLine = { shape: 'line'; type: 'job'; about?: 'command' | 'agent' | 'monitor'; name?: string; state: JobState;
  code?: string; output?: string; event?: string;
  /** Claude Code's own sentence, for a state or a subject not known here. */
  summary?: string;
  /** It did not end before the session's previous run did: nobody stopped it. */
  previous?: true; count?: number };

/** An automatic event. */
export type EventLine =
  | { shape: 'line'; type: 'routineRun'; name: string; slot: string; late: boolean; text: string; opens?: CardTarget }
  | { shape: 'line'; type: 'undelivered'; to: string; why: 'ended' | 'other'; reason?: string; quote?: string }
  /** A message to another machine given up on: why. */
  | { shape: 'line'; type: 'dropped'; to: string; machine: string; code: 'expired' | 'identity' | 'removed'; days?: number; quote?: string }
  /** What the harness says of another session, or of messages to it. */
  | { shape: 'line'; type: 'peer'; notice: 'idle' | 'exited' | 'unavailable' | 'expired'; name?: string; summary?: string }
  | { shape: 'line'; type: 'delivery'; status: 'held' | 'denied' | 'expired' | 'delivered' | 'refused' | 'dropped' | 'unknown'; count: number; to: string[] }
  | { shape: 'line'; type: 'reminder'; tasks: { id: string; title: string; taken: boolean }[] }
  | { shape: 'line'; type: 'taskLost'; to: string; machine: string; opens?: CardTarget }
  | { shape: 'line'; type: 'taskDropped'; title: string; reason?: string; opens?: CardTarget }
  | JobLine
  /** Successful commands in a row (`groupJobs`). */
  | { shape: 'line'; type: 'jobs'; names: string[] }
  | { shape: 'line'; type: 'limitReset' }
  | { shape: 'line'; type: 'rigCompaction'; percent?: number; minutes?: number; manual?: true }
  | { shape: 'line'; type: 'rigCompacted' }
  | { shape: 'line'; type: 'rigRestore' }
  | { shape: 'line'; type: 'rigWake'; count: number; rows: string[] }
  | { shape: 'line'; type: 'rigSeat'; role: string; rig: string }
  /** A `<ledge-…>` type this version does not know: its text alone. */
  | { shape: 'line'; type: 'unknown'; text: string; opens?: CardTarget };

export type ChatCard = BubbleCard | DecisionCard | EventLine;

export interface ReadOptions { /** The PC shortened this item's text (the phone's `cut`). */ cut?: boolean }

/* ------------------------------------------------------------------ text */

/** A body as it was before the daemon put it on one line. */
const lines = (s: string): string => s.replace(/ ?⏎ ?/g, '\n').trim();
/** A tag's start left at the end of a text cut inside it. */
const openTail = /<\/?[a-z_-]*$/i;
/** A command meant for the agent, in the text of a type or a wording not known here. */
const AGENT_COMMAND = /\bledge (?:adopt|attach|brain|bridge|decide|handover|hook|issues|launch|leave|mockup|pr|read|release|report|role|routine|send|sessions|setup|start|task|uninstall|where|who)\b|\brig (?:add|capture|config|daemon|down|handoff|launch|ps|queue|restore|seat|send|snapshot|specs?|start|status|transcript|up|watchdog|whoami)\b|\bSendMessage\b/;
/** Ledge's text without what is not for the person: its tags, and each clause that gives the agent a command. */
function forPerson(s: string): string {
  const bare = lines(s).replace(/<\/?[a-z][\w:.-]*(?:[\s/][^<>]*)?>/gi, '').replace(openTail, '').replace(/ ?\([^()]*\)/g, m => (AGENT_COMMAND.test(m) ? '' : m));
  const said = bare.split(/(?<=[.;!?])\s+|\n/).filter(c => !AGENT_COMMAND.test(c)).join(' ').trim();
  return said.endsWith(';') ? `${said.slice(0, -1).trimEnd()}.` : said;
}
const num = (s: string | undefined): number | undefined => (s === undefined ? undefined : Number(s));
/** An object without its undefined fields. */
function some<T extends object>(o: { [K in keyof T]: T[K] | undefined }): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/* ------------------------------------------------------------------ Ledge's frames */

interface Frame { tag: string; attrs: ReadonlyMap<string, string>; body: string; /** Its closing tag never came. */ open: boolean }
const KNOWN = new Set(['message', 'notice', 'task', 'routine', 'handover']);
/** A frame's opening tag, in any writing: a later version's may hold an attribute without quotes, or close itself. */
const FRAME = /^<ledge-([a-z][\w-]*)(?=[\s/>])([^<>]*)>/i;
/** The attributes as Ledge writes them, the only ones a known type may have. */
const ATTRS = /^(?:\s+[\w-]+="[^"]*")*\s*$/;

/** The frames a text is made of, when it holds nothing else. The last one may miss its closing tag. */
function framesOf(text: string): Frame[] | null {
  const out: Frame[] = [];
  for (let rest = text.trim(); rest; rest = rest.trimStart()) {
    const m = FRAME.exec(rest);
    if (!m) return null;
    const strict = ATTRS.test(m[2]!);
    if (!strict && KNOWN.has(m[1]!.toLowerCase())) return null;
    if (m[2]!.endsWith('/')) { out.push({ tag: m[1]!, attrs: new Map(), body: '', open: false }); rest = rest.slice(m[0].length); continue; }
    const after = rest.slice(m[0].length), close = `</ledge-${m[1]!}>`, end = after.indexOf(close);
    const attrs = new Map(strict ? [...m[2]!.matchAll(/([\w-]+)="([^"]*)"/g)].map(a => [a[1]!, a[2]!] as const) : []);
    out.push({ tag: m[1]!, attrs, body: (end < 0 ? after.replace(openTail, '') : after.slice(0, end)).trim(), open: end < 0 });
    rest = end < 0 ? '' : after.slice(end + close.length);
  }
  return out.length ? out : null;
}

/** Ledge escapes every `<` of these bodies: one left means somebody else wrote it. */
const ESCAPED = new Set(['message', 'notice', 'task', 'routine']);

function ofFrame(f: Frame, whole: boolean): ChatCard | null {
  if (ESCAPED.has(f.tag) && f.body.includes('<')) return null;
  const card = f.tag === 'message' ? messageFrame(f) : f.tag === 'task' ? taskFrame(f) : f.tag === 'notice' ? noticeFrame(f)
    : f.tag === 'routine' ? routineFrame(f) : f.tag === 'handover' ? handoverFrame(f) : null;
  if (card) return card;
  // A wording of a later version: its text, once the frame is sure to be one. A known type always carries attributes.
  if ((f.open && !whole) || (KNOWN.has(f.tag) && f.attrs.size === 0)) return null;
  // Nothing in it for the person: its type alone, never its tags nor its commands.
  return { shape: 'line', type: 'unknown', text: forPerson(f.body) || f.tag.replaceAll('-', ' ') };
}

/* Messages. */

const AGENT_NOTE = /^\(message de la session (.+?), pas de l'utilisateur ; pour répondre : (?:SendMessage vers (.+?)|ledge send (.+?) "…")\)\s*/;
const PROGRAM_NOTE = /^\(message du programme (.+?), pas de l'utilisateur ; pas de réponse possible\)\s*/;
const POINTER = /\[message de \d+ caractères, \d+ lignes? : lis-le en entier avec ledge read \S+\]$/;
/** The names a group message opens with. One that starts with a small letter may be ordinary words: it is left alone. */
const GROUP = /^\(à (?:tout le projet ((?:[^()\n]|\([^()\n]*\)){1,80})|([^()\n,a-zà-ÿ](?:[^()\n,]|\([^()\n,]*\)){0,60}(?:, [^()\n,a-zà-ÿ](?:[^()\n,]|\([^()\n,]*\)){0,60})*))\)\s+/;

function grouped(text: string): { to?: string[]; toProject?: string; text: string } {
  const m = GROUP.exec(text);
  if (!m) return { text };
  return { ...(m[1] ? { toProject: m[1] } : { to: m[2]!.split(', ') }), text: text.slice(m[0].length) };
}
function messageText(body: string): { to?: string[]; toProject?: string; text: string; cut?: true } {
  const m = POINTER.exec(body);
  if (!m) return grouped(lines(body));
  const g = grouped(lines(body.slice(0, m.index))), said = g.text.endsWith('…') ? g.text.slice(0, -1).trimEnd() : g.text;
  // The start the daemon cuts past its length ends with « … » of its own.
  return { ...g, text: `${said.endsWith('…') ? said.slice(0, -1).trimEnd() : said}…`, cut: true };
}
function messageFrame(f: Frame): ChatCard | null {
  const from = f.attrs.get('from');
  const note = AGENT_NOTE.exec(f.body) ?? PROGRAM_NOTE.exec(f.body);
  if (!from || !note || note[1] !== from || (note[2] ?? note[3] ?? from) !== from) return null;
  return some<BubbleCard>({ shape: 'bubble', type: 'message', from, id: f.attrs.get('id'), ...messageText(f.body.slice(note[0].length)) });
}

const BROADCAST = /^Message de l'utilisateur \(à ([^\n]{1,300}?)\) : ([\s\S]+)$/;
function broadcast(text: string): ChatCard | null {
  const m = BROADCAST.exec(text.trim());
  if (!m) return null;
  const project = /^tout le projet (.+)$/.exec(m[1]!);
  return { shape: 'bubble', type: 'broadcast', ...(project ? { toProject: project[1]! } : { to: m[1]!.split(', ') }), text: lines(m[2]!) };
}

/* Notices of Ledge: a message not delivered. */

const ENDED = /^la session (?:n'existe plus|s'est terminée)/;
const quoteOf = (text: string): string | undefined => /^Ledge n'a pas pu remettre ton message à .+? \(« ([\s\S]*?) »\) : /.exec(text)?.[1] || undefined;
function undelivered(to: string, text: string, reason: string | undefined): ChatCard {
  const ended = reason !== undefined && ENDED.test(reason);
  return some<EventLine>({ shape: 'line', type: 'undelivered', to, why: ended ? 'ended' : 'other', reason: ended ? undefined : reason && forPerson(reason), quote: quoteOf(text) });
}
type Dropped = { code: string; address: string; machine: string; days?: number };
function droppedMessage(d: Dropped, text: string): ChatCard | null {
  if (d.code !== 'identity' && d.code !== 'removed' && (d.code !== 'expired' || d.days === undefined)) return null;
  return some<EventLine>({ shape: 'line', type: 'dropped', to: d.address, machine: d.machine, code: d.code, days: d.days, quote: quoteOf(text) });
}
function droppedOf(attrs: ReadonlyMap<string, string>, address?: string): Dropped | undefined {
  const code = attrs.get('code'), machine = attrs.get('machine'), to = address ?? attrs.get('address');
  return code && machine && to ? some<Dropped>({ code, machine, address: to, days: num(attrs.get('days')) }) : undefined;
}
function noticeFrame(f: Frame): ChatCard | null {
  const to = f.attrs.get('to');
  if (!to || !f.body.startsWith("Ledge n'a pas pu remettre ton message à ")) return null;
  const end = ' ») : ', at = f.body.lastIndexOf(end);
  const dropped = droppedOf(f.attrs, to);
  return (dropped && droppedMessage(dropped, f.body)) ?? undelivered(to, f.body, at < 0 ? undefined : f.body.slice(at + end.length));
}

/* Tasks. */

const GIVEN = /^Tâche de (.+?) : « ([\s\S]+?) »\. Lis-la : /;
const GIVEN_BY_PASS = /^Tâche passée par (.+?)(?: \(([\s\S]*?)\))?, confiée par .+? : « ([\s\S]+?) »\. Lis-la : /;
const TASK = /^Tâche « ([\s\S]+?) » (terminée par|refusée par|refusée|annulée par|passée à|abandonnée) ?([\s\S]*)$/;
const HELD = /^Tu es au repos et tu tiens encore /;
const HELD_TASK = /\b(t[0-9a-z]{1,40}) « ([\s\S]{1,400}?) » \((à prendre|prise)\)/g;

/** A pointer about a task, by what Ledge wrote in it; null: a wording not known here. */
function taskText(id: string, raw: string, from: string | undefined, dropped?: Dropped): ChatCard | null {
  const text = lines(raw), opens: CardTarget = { kind: 'task', id };
  const given = GIVEN.exec(text);
  if (given) return { shape: 'card', type: 'taskGiven', by: given[1]!, title: given[2]!, opens };
  const passed = GIVEN_BY_PASS.exec(text);
  if (passed) return some<DecisionCard>({ shape: 'card', type: 'taskGiven', by: passed[1]!, title: passed[3]!, note: passed[2], opens });
  if (HELD.test(text)) {
    const tasks = [...text.matchAll(HELD_TASK)].map(m => ({ id: m[1]!, title: m[2]!, taken: m[3] === 'prise' }));
    return tasks.length ? { shape: 'line', type: 'reminder', tasks } : null;
  }
  const m = TASK.exec(text);
  if (!m) return null;
  const title = m[1]!, tail = m[3]!.replace(/\(ledge task show [^()]*\)?$/, '').trimEnd().replace(/\.? ?Arrête d'y travailler\.?$/, '').trim();
  /** « Max : what they said », or the name alone. The pointer says who it comes from, so a name may hold « : ». */
  const split = (s: string): { by: string; said?: string } => {
    const name = from && (s === from || s.startsWith(`${from} : `)) ? from : s.split(' : ')[0]!;
    return some({ by: name, said: s.slice(name.length).replace(/^ : /, '').trim() || undefined });
  };
  switch (m[2]) {
    case 'terminée par': {
      const { by, said } = split(tail), cut = said?.endsWith('…') ? true as const : undefined;
      return by === 'Ledge' ? some<DecisionCard>({ shape: 'card', type: 'answered', title, answer: said && sentence(said), cut, opens })
        : some<DecisionCard>({ shape: 'card', type: 'taskDone', title, by, result: said, cut, opens });
    }
    case 'refusée par': { const { by, said } = split(tail); return some<DecisionCard>({ shape: 'card', type: 'taskRefused', title, by, reason: said, opens }); }
    case 'refusée': return some<DecisionCard>({ shape: 'card', type: 'taskRefused', title, by: from, reason: tail.replace(/^: /, '') || undefined, opens });
    case 'annulée par': { const { by, said } = split(tail); return some<DecisionCard>({ shape: 'card', type: 'taskCancelled', title, by, reason: said && sentence(said), opens }); }
    case 'passée à': { const [to, by] = tail.split(' par '); return some<DecisionCard>({ shape: 'card', type: 'taskPassed', title, to: to!, by, opens }); }
    default:
      if (dropped?.code === 'task_expired') return { shape: 'line', type: 'taskLost', to: dropped.address, machine: dropped.machine, opens };
      return some<EventLine>({ shape: 'line', type: 'taskDropped', title, reason: tail.replace(/^: /, '') || undefined, opens });
  }
}
/** Its first letter a capital. */
const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
function taskFrame(f: Frame): ChatCard | null {
  const id = f.attrs.get('id'), from = f.attrs.get('from');
  return id && from ? taskText(id, f.body, from, droppedOf(f.attrs)) : null;
}

/* Routines. */

function routineFrame(f: Frame): ChatCard | null {
  const name = f.attrs.get('name'), slot = f.attrs.get('slot'), answer = f.attrs.get('answer');
  if (!name) return null;
  const opens: CardTarget = { kind: 'routine', name };
  if (slot) return { shape: 'line', type: 'routineRun', name, slot, late: f.attrs.get('late') === 'true', text: lines(f.body), opens };
  if (answer !== 'approved' && answer !== 'refused') return null;
  const change = /^L'utilisateur a (?:activé|refusé) ta modification de la routine /.test(f.body);
  // A new routine refused is gone: nothing to open.
  const base = { shape: 'card' as const, type: 'routineAnswer' as const, name, answer: answer as 'approved' | 'refused', change, ...(answer === 'refused' && !change ? {} : { opens }) };
  const said = answer === 'approved' ? / » : ([\s\S]+?)\.?$/.exec(f.body)?.[1] : undefined;
  const plain = said && /^(\d\d:\d\d(?:, \d\d:\d\d)*) \((.+)\)$/.exec(said);
  return { ...base, ...(plain ? { hours: plain[1]!.split(', '), days: plain[2]! } : said ? { when: said } : {}) };
}

function handoverFrame(f: Frame): ChatCard | null {
  if (f.open && !f.body.startsWith('Ton contexte est presque plein')) return null;
  return some<DecisionCard>({ shape: 'card', type: 'handover', percent: num(/^Ton contexte est presque plein \((\d+) %\)/.exec(f.body)?.[1]) });
}

/* ------------------------------------------------------------------ Ledge's words without a frame */

const PR = /^L[’']utilisateur te confie ([#!]\d+) « ([\s\S]+?) » : lance ledge pr show \d+, sa consigne et la marche à suivre y sont\.?$/;
const PR_BRIEF = /^L[’']utilisateur te confie ([#!]\d+) « (.+?) » \((https?:\/\/[^\s)]+)\)(?:, à travailler dans .+)?\.\n\nSa consigne :\n([\s\S]*)$/;
function prGiven(text: string): ChatCard | null {
  const m = PR.exec(text);
  if (m) return { shape: 'card', type: 'prGiven', ref: m[1]!, title: m[2]!, opens: { kind: 'pr', ref: m[1]! } };
  const b = PR_BRIEF.exec(text);
  if (!b) return null;
  // What follows is the way to proceed, for the agent.
  const order = b[4]!.split(/\n\n(?:Les fils choisis : |Le dernier commit de )/)[0]!.trim();
  return { shape: 'card', type: 'prGiven', ref: b[1]!, title: b[2]!, ...(order ? { order } : {}), opens: { kind: 'pr', ref: b[1]!, url: b[3]! } };
}

const RELIEF = /^Tu prends la relève de (.+?), dont le contexte était plein\. Voici son bilan :\n\n([\s\S]+)$/;
function relief(text: string): ChatCard | null {
  const m = RELIEF.exec(text);
  return m && { shape: 'card', type: 'relief', of: m[1]!, report: m[2]!.split(/\n\nSes tâches en cours te sont passées par Ledge/)[0]!.trim() };
}

/* ------------------------------------------------------------------ Claude Code */

const LIMIT = /^Your claude\.ai usage limit has reset\. Continue the task you were working on\b[^\n]{0,200}$/;
/** A slash command alone on its line; `/home/me` is a path. */
const COMMAND = /^\/[a-z][\w:.-]*(?: [^\n]{1,160})?$/i;

const field = (xml: string, name: string): string | undefined => {
  const open = `<${name}>`, at = xml.indexOf(open), end = at < 0 ? -1 : xml.indexOf(`</${name}>`, at);
  return end < 0 ? undefined : xml.slice(at + open.length, end).trim();
};
const entities = (s: string): string => s.replace(/&(lt|gt|quot|#39|amp);/g, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e]!);
const JOB_STATE: Record<string, JobState> = { completed: 'done', failed: 'failed', killed: 'stopped', stopped: 'stopped' };

function jobOf(xml: string): JobLine {
  // Cut inside its last field: what came of it still reads.
  const summary = entities(field(xml, 'summary') ?? ''), event = field(xml, 'event') ?? /<event>([\s\S]*)$/.exec(xml)?.[1]?.replace(openTail, '').trim();
  const state = JOB_STATE[field(xml, 'status') ?? ''] ?? 'other';
  const job = (o: { [K in 'about' | 'name' | 'state' | 'code' | 'previous' | 'count' | 'summary']?: JobLine[K] }): JobLine =>
    some<JobLine>({ shape: 'line', type: 'job', state, output: field(xml, 'output-file'), event: event ? entities(event) : undefined, ...o } as JobLine);
  let m: RegExpExecArray | null;
  if ((m = /^Monitor event: "([\s\S]+)"$/.exec(summary))) return job({ about: 'monitor', name: m[1]!, state: 'event' });
  if ((m = /^Monitor "([\s\S]+)" /.exec(summary))) return job({ about: 'monitor', name: m[1]!, state: state === 'failed' ? 'failed' : 'ended' });
  if ((m = /^(\d+) background shell command tasks didn't finish before /.exec(summary))) return job({ about: 'command', state: 'stopped', previous: true, count: Number(m[1]) });
  if (/^Background shell command didn't finish before /.test(summary)) return job({ about: 'command', state: 'stopped', previous: true });
  if ((m = /^(?:Background agent|Agent) "([\s\S]+)" ([\s\S]*)$/.exec(summary))) {
    const waiting = m[2]!.startsWith('is waiting on its own background work'), previous = m[2]!.startsWith("didn't finish before ");
    return job({ about: 'agent', name: m[1]!, ...(waiting ? { state: 'waiting' } : previous ? { state: 'stopped', previous: true } : {}) });
  }
  if ((m = /^Background command "([\s\S]+)" ([^"]*)$/.exec(summary))) return job({ about: 'command', name: m[1]!, code: /\bexit code (-?\d+)/.exec(m[2]!)?.[1] });
  return job({ summary });
}
const NOTIFICATION = /^<task-notification>([\s\S]*?)(?:<\/task-notification>|$)/;
function notifications(text: string): ChatCard[] | null {
  const out: ChatCard[] = [];
  for (let rest = text.trim(); rest;) {
    const m = NOTIFICATION.exec(rest);
    if (!m || !m[1]!.includes('<summary>')) return null;
    out.push(jobOf(m[1]!));
    rest = rest.slice(m[0].length).trimStart();
  }
  return out.length ? out : null;
}

/* ------------------------------------------------------------------ OpenRig's own instructions */

const AUTO_COMPACTION = /^OpenRig automatic compaction preparation is now required\.\nContext usage was (\d+)%/;
const MANUAL_COMPACTION = /^OpenRig manual compaction was requested for this seat\. /;
const BOUNDARY = /^OpenRig post-compaction turn boundary\. Please acknowledge this message briefly\.[^\n]{0,200}$/;
const RESTORE = /^Please respond to this normal user message now by restoring this Claude session after compaction\.\nThis is the operator-authorized OpenRig restore request\b/;
const WATCHDOG = /^\[OpenRig watchdog scheduler · [^\n]*\]\n([\s\S]+)$/;
const IDENTITY = /^OpenRig-generated identity context \(not a project task\):\n([^\s@]+)@([^\s@]+)\n/;

function rigText(text: string): ChatCard | null {
  const auto = AUTO_COMPACTION.exec(text);
  if (auto) return some<EventLine>({ shape: 'line', type: 'rigCompaction', percent: Number(auto[1]), minutes: num(/^The (\d+)-minute ceiling/m.exec(text)?.[1]) });
  if (MANUAL_COMPACTION.test(text)) {
    const ms = num(/; (\d+) ms remaining when /.exec(text)?.[1]);
    return some<EventLine>({ shape: 'line', type: 'rigCompaction', manual: true, minutes: ms === undefined ? undefined : Math.round(ms / 60_000) || undefined });
  }
  if (BOUNDARY.test(text)) return { shape: 'line', type: 'rigCompacted' };
  if (RESTORE.test(text)) return { shape: 'line', type: 'rigRestore' };
  const wake = WATCHDOG.exec(text);
  if (wake) {
    const rows = [...new Set(wake[1]!.match(/\bqitem-[A-Za-z0-9-]+/g) ?? [])];
    const count = num(/\b(\d+) (?:parked rows|open obligations?)\b/.exec(wake[1]!)?.[1]) ?? (rows.length || 1);
    return { shape: 'line', type: 'rigWake', count, rows };
  }
  const seat = IDENTITY.exec(text);
  if (seat) {
    const said = (key: string) => new RegExp(`^- ${key}: (.+)$`, 'm').exec(text)?.[1]?.trim();
    return { shape: 'line', type: 'rigSeat', role: said('member_label') ?? said('member') ?? seat[1]!, rig: said('rig') ?? seat[2]! };
  }
  return null;
}

/* ------------------------------------------------------------------ items */

/** A prompt that is one paste and nothing else, without its tags: how Claude Code wraps what a program types at once. Words
 *  typed beside a paste are the person's. */
function unwrapped(prompt: string): string {
  const parts = pastedParts(prompt);
  return parts.length === 1 && parts[0]!.kind === 'pasted' ? parts[0]!.text : prompt;
}

/** The start of a long instruction: its first sentence, at most 200 characters. */
function leadOf(text: string): string {
  const first = (text.split('\n').map(l => l.replace(/^#+\s*/, '').trim()).find(Boolean) ?? '');
  const stop = /^[\s\S]{20,200}?[.!?…](?=\s|$)/.exec(first)?.[0] ?? first;
  return stop.length > 200 ? `${stop.slice(0, 199).trimEnd()}…` : stop;
}

function readPrompt(item: Extract<ThreadItem, { kind: 'prompt' }>, o: ReadOptions): ChatCard[] | null {
  // Typed or pasted by the person in one of Ledge's screens: theirs, whatever it quotes. A slash command is theirs too.
  if (item.typed === 'person') return COMMAND.test(item.text.trim()) ? [{ shape: 'bubble', type: 'command', text: item.text.trim() }] : null;
  const text = (item.brief?.mission ?? unwrapped(item.text)).trim();
  const frames = framesOf(text);
  if (frames) {
    const cards = frames.map(f => ofFrame(f, o.cut === true || text.length >= 8_000));
    if (cards.every(c => c !== null)) return cards;
  }
  const one = prGiven(text) ?? relief(text) ?? broadcast(text) ?? rigText(text) ?? (LIMIT.test(text) ? { shape: 'line', type: 'limitReset' } as const : null);
  if (one) return [one];
  const jobs = notifications(text);
  if (jobs) return jobs;
  if (item.brief) {
    const lead = leadOf(text);
    return [some<DecisionCard>({ shape: 'card', type: 'brief', role: item.brief.label ?? item.brief.role, lead: lead || undefined, text: lead && lead !== text ? text : undefined })];
  }
  // Typed, never pasted.
  return COMMAND.test(item.text.trim()) ? [{ shape: 'bubble', type: 'command', text: item.text.trim() }] : null;
}

function readNotice(item: Extract<ThreadItem, { kind: 'notice' }>): ChatCard[] | null {
  // OpenRig's blocks, a change of mode and « Rattacher à Ledge » have their own rows already.
  if (item.rig || item.mode || item.adopted) return null;
  if (item.task) {
    const opens: CardTarget = { kind: 'task', id: item.task };
    if (item.outgoing && item.taskOp) {
      const [first, ...rest] = (item.summary ?? '').split('\n');
      const title = /^Tâche « ([\s\S]+) » (?:confiée à|passée à|rendue à|refusée, rendue à|annulée pour) /.exec(item.text)?.[1] ?? first ?? '', said = rest.join('\n').trim() || undefined;
      const cut = said?.endsWith('…') ? true as const : undefined, to = item.name ?? '';
      switch (item.taskOp) {
        case 'give': return [{ shape: 'card', type: 'taskGiven', to, title, opens }];
        case 'pass': return [some<DecisionCard>({ shape: 'card', type: 'taskPassed', to, title, note: said, opens })];
        case 'done': return [some<DecisionCard>({ shape: 'card', type: 'taskDone', title, result: said, cut, opens })];
        case 'refuse': return [some<DecisionCard>({ shape: 'card', type: 'taskRefused', title, reason: said, opens })];
        case 'cancel': return [some<DecisionCard>({ shape: 'card', type: 'taskCancelled', title, reason: said, opens })];
      }
    }
    if (item.dropped?.code === 'task_expired') return [{ shape: 'line', type: 'taskLost', to: item.dropped.address, machine: item.dropped.machine, opens }];
    const known = taskText(item.task, item.text, item.name, item.dropped);
    if (known) return [known];
    const text = [item.text, item.summary ?? ''].map(forPerson).find(s => /[\p{L}\d]/u.test(s));
    return text ? [{ shape: 'line', type: 'unknown', text, opens }] : null;
  }
  switch (item.notice) {
    case 'idle': case 'exited': case 'unavailable': case 'expired':
      return [some<EventLine>({ shape: 'line', type: 'peer', notice: item.notice, name: item.name, summary: item.summary })];
    case 'delivery':
      if (item.status === 'refused' && item.text.startsWith("Ledge n'a pas pu remettre")) return [undelivered(item.name ?? item.recipients?.[0] ?? '', item.text, item.reason)];
      return [{ shape: 'line', type: 'delivery', status: item.status ?? 'unknown', count: item.count ?? 1, to: item.recipients ?? [] }];
    case 'other': {
      if (item.dropped) return [droppedMessage(item.dropped, item.text) ?? undelivered(item.dropped.address, item.text, item.reason)];
      // A phone is not told why: what Ledge wrote still says to whom, and the reason.
      if (item.status === 'dropped' && item.name) return [undelivered(item.name, item.text, item.reason)];
      const text = forPerson(item.text);
      return text ? [{ shape: 'line', type: 'unknown', text }] : null;
    }
  }
}

/** What a thread item is, in the order to show it; null: nothing of this file's, the screen draws it as it always did. */
export function readCards(item: ThreadItem, o: ReadOptions = {}): ChatCard[] | null {
  if (item.helperId) return null;
  if (item.kind === 'prompt') return readPrompt(item, o);
  if (item.kind === 'notice') return readNotice(item);
  if (item.kind === 'received' && !item.rig) return [{ shape: 'bubble', type: 'message', from: item.from, ...messageText(item.text) }];
  return null;
}

/** A command that ended well, which joins the ones right before it. */
export const groupable = (c: ChatCard): c is JobLine & { name: string } => c.shape === 'line' && c.type === 'job' && c.about === 'command' && c.state === 'done' && c.name !== undefined;
/** Commands that ended well in a row, as one line; a single one stays as it is. What was shown between two of them (the
 *  agent's words, its actions) is the screen's to know. */
export const groupJobs = (jobs: readonly (JobLine & { name: string })[]): EventLine => (jobs.length === 1 ? jobs[0]! : { shape: 'line', type: 'jobs', names: jobs.map(j => j.name) });
