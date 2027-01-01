/* How a chat card (`cards.ts`) is shown: its icon, its tone and its words, in French and in English, the same on every
   screen (docs/mockups/chat-cards). A screen only draws three shapes: the bubble, the card and the line. A case is changed
   here and nowhere else. */
import { remoteAddress } from '@ledge/protocol';
import type { CardTarget, ChatCard, DecisionCard, EventLine, JobLine } from './cards';

export type CardLang = 'fr' | 'en';
export type CardIcon = keyof typeof CARD_ICONS;
export type CardTone = 'ok' | 'info' | 'warn' | 'bad' | 'task' | 'accent' | 'muted';
/** A sentence: plain words, and those that stand out. */
export type Rich = (string | { b: string })[];
/** A folded part: its button's words, and its text. Without `text`, the task's whole result, which the screen reads. Unfolded, it takes the body's place. */
export interface CardFold { label: string; text?: string; task?: string }
export interface CardFace {
  shape: 'card'; icon: CardIcon; tone: CardTone; head: Rich; title: string;
  /** Under the title: `quiet` in the secondary colour. */
  body?: string; quiet?: boolean;
  /** A routine's hours. */
  chips?: string[];
  fold?: CardFold;
  /** What a click opens, and how the action is named. */
  opens?: { target: CardTarget; label: string };
}
export interface LineFace {
  shape: 'line'; icon: CardIcon; tone: CardTone; head: Rich;
  /** A second line always in sight: what a watch saw. */
  second?: string;
  /** Folded under the line; `code` in the fixed-width font. */
  detail?: { text: string; code?: true }[];
  opens?: { target: CardTarget; label: string };
}
export interface BubbleFace {
  shape: 'bubble'; type: 'message' | 'broadcast' | 'command';
  /** The agent who talks; left out: the person. */
  from?: string;
  /** « à Otto, Iris et Kai ». */
  to?: string;
  text: string;
}
export type Face = CardFace | LineFace | BubbleFace;

/** 24-unit paths, drawn with a 1.9 stroke, round caps and joins. */
export const CARD_ICONS = {
  clock: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M12 6v6l4 2', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18',
  task: 'M9 4h6v3H9zM15 5h3v16H6V5h3M9 13l2 2 4-4', out: 'M5 12h14M13 6l6 6-6 6', right: 'M9 6l6 6-6 6',
  pr: 'M6 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM6 9v12M18 15a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM18 15V8a2 2 0 0 0-2-2h-4',
  hand: 'M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6', bot: 'M5 8h14v11H5zM12 8V4M9 13h.01M15 13h.01',
  gauge: 'M4 18a9 9 0 1 1 16 0M12 14l4-5', rig: 'M12 2.5 20.5 7.25v9.5L12 21.5l-8.5-4.75v-9.5zM12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7',
  stop: 'M7 7h10v10H7z', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01', info: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M12 11v6M12 7h.01',
  star: 'M5 4h14v16l-7-4-7 4z', reply: 'M9 8L4 13l5 5M4 13h10a6 6 0 0 1 6 6', mail: 'M3 6h18v12H3zM3 7l9 7 9-7'
} as const;

/** A session as every screen names it: « Nova (PC) » on another machine. */
const who = (name: string): string => { const r = remoteAddress(name); return r ? `${r.name} (${r.machine})` : name; };
const list = (names: readonly string[], lang: CardLang): string => new Intl.ListFormat(lang, { type: 'conjunction' }).format(names.map(who));
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A sentence with its `*strong*` parts, and the values put in place of `{name}`: a value is never read for marks. */
function rich(pattern: string, values: Record<string, string | number> = {}): Rich {
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
  return pattern.split(/(\*[^*]+\*)/).filter(Boolean).map(p => (p.startsWith('*') ? { b: fill(p.slice(1, -1)) } : fill(p)));
}

const fr = {
  openRoutine: 'Ouvrir la routine', openTask: 'Ouvrir la tâche', openPr: 'Ouvrir la PR',
  routine: {
    approved: 'Tu as *activé* la routine', approvedChange: 'Tu as *activé* la modification de',
    refused: 'Tu as *refusé* la routine', refusedChange: 'Tu as *refusé* la modification de',
    notPlanned: 'Elle n’est pas programmée.', unchanged: 'Elle garde ses horaires d’avant.',
    run: 'Routine *{name}* de {slot}', late: 'Routine *{name}* de {slot}, lancée en retard'
  },
  toList: (names: string) => `à ${names}`, toProject: (p: string) => `à tout le projet ${p}`,
  undelivered: 'Message à *{to}* non remis : {why}', undeliveredPlain: 'Message à *{to}* non remis', ended: 'sa session est fermée',
  dropped: {
    expired: 'Message à *{to}* jeté : {machine} injoignable depuis {days} jours',
    identity: 'Message à *{to}* jeté : la nouvelle identité de {machine} a été acceptée sans l’envoyer',
    removed: 'Message à *{to}* jeté : {machine} a été retirée de tes machines'
  },
  peer: {
    idle: '*{name}* a terminé son tour', exited: 'Session *{name}* fermée',
    unavailable: 'Aucun avis de fin à attendre de *{name}*', expired: 'Plus d’avis de fin attendu de *{name}* : délai dépassé'
  },
  another: 'une autre session',
  delivery: (n: number, status: Extract<EventLine, { type: 'delivery' }>['status']): string => {
    const s = n > 1 ? 's' : '';
    return `${n > 1 ? `${n} messages` : 'Message'} à *{to}* ${{
      held: `retenu${s} : en attente d’approbation`, denied: `non remis : refusé${s} par son utilisateur`, expired: `non remis : jamais approuvé${s}`,
      refused: `non remis : la session ${n > 1 ? 'les' : 'le'} refuse`, dropped: `non remis : rejeté${s} par sa boîte de réception`,
      delivered: `remis après approbation`, unknown: ': avis de remise'
    }[status]}`;
  },
  task: {
    given: '*Tâche confiée* par {by}', givenTo: '*Tâche confiée* à {to}', done: '{by} a *terminé* la tâche', refused: '{by} a *refusé* la tâche',
    cancelled: '{by} a *annulé* la tâche', passed: '{by} a *passé à {to}* la tâche', answered: 'Tu as *répondu* à', whole: 'Lire tout le résultat', wholeAnswer: 'Lire toute la réponse'
  },
  reminder: (n: number) => `Rappel de Ledge : *${n} tâche${n > 1 ? 's' : ''}* encore ouverte${n > 1 ? 's' : ''}`, taken: 'en cours', toTake: 'à prendre',
  lost: 'Résultat perdu : la tâche confiée à *{to}* a expiré sur {machine}', abandoned: 'Tâche abandonnée : *{title}*',
  pr: 'Tu as *confié la PR* {ref}', mr: 'Tu as *confié la MR* {ref}',
  handover: '*Relève demandée*', handoverTitle: 'Une nouvelle session va prendre la suite',
  handoverBody: (p: number | undefined, self: string) => `${p === undefined ? 'Contexte presque plein.' : `Contexte rempli à ${p} %.`} ${self} écrit d’abord son bilan.`,
  relief: '*Relève*', reliefTitle: (of: string) => `Suite de ${of}`, readReport: 'Lire le bilan',
  brief: '*Consigne de départ*', readBrief: 'Lire la consigne',
  limit: 'Limite d’usage remise à zéro, *le travail reprend*',
  job: {
    done: '*{name}* : terminé', failed: '*{name}* : échec', failedCode: '*{name}* : échec (code {code})', stopped: '*{name}* : arrêté', other: '*{name}*',
    agent: 'Sous-agent *{name}*', agentDone: 'Sous-agent *{name}* : terminé', agentFailed: 'Sous-agent *{name}* : échec', agentStopped: 'Sous-agent *{name}* : arrêté',
    agentWaiting: 'Sous-agent *{name}* : attend une de ses commandes', watchEnded: '*{name}*, fin du suivi', watchFailed: '*{name}* : échec du suivi',
    stoppedMany: (n: number) => (n > 1 ? `*${n} commandes* en arrière-plan : arrêtées` : '*Commande en arrière-plan* : arrêtée'),
    previous: (kind: 'agent' | 'command', n: number) => `${kind === 'agent' ? 'Arrêté' : n > 1 ? 'Arrêtées' : 'Arrêtée'} avec la session d’avant.`,
    background: 'Commande lancée en arrière-plan', many: '*{n} commandes* terminées en arrière-plan', unnamed: 'Travail en arrière-plan'
  },
  rig: {
    compaction: 'OpenRig prépare un résumé : contexte rempli à *{percent} %*', manual: 'OpenRig prépare un résumé, *demandé à la main*',
    compactionDetail: (min: number | undefined) => `OpenRig demande à l’agent de noter où il en est, puis d’attendre.${min === undefined ? '' : ` Il a ${min} minute${min > 1 ? 's' : ''}.`}`,
    compacted: 'Contexte résumé par OpenRig, *la reprise suit*', restore: 'OpenRig demande à l’agent de *reprendre où il en était*', restoreDetail: 'L’agent relit d’abord ce qu’il avait noté avant le résumé.',
    wake: (n: number) => `OpenRig réveille l’agent : *${n} demande${n > 1 ? 's' : ''}* encore ouverte${n > 1 ? 's' : ''}`, seat: 'Poste attribué : *{role}*, rig {rig}'
  },
  unknown: 'Ledge : *{text}*'
};
type Words = typeof fr;
const en: Words = {
  openRoutine: 'Open the routine', openTask: 'Open the task', openPr: 'Open the PR',
  routine: {
    approved: 'You *turned on* the routine', approvedChange: 'You *accepted* the change to', refused: 'You *refused* the routine', refusedChange: 'You *refused* the change to',
    notPlanned: 'It is not scheduled.', unchanged: 'It keeps its previous schedule.', run: 'Routine *{name}* of {slot}', late: 'Routine *{name}* of {slot}, started late'
  },
  toList: names => `to ${names}`, toProject: p => `to the whole ${p} project`,
  undelivered: 'Message to *{to}* not delivered: {why}', undeliveredPlain: 'Message to *{to}* not delivered', ended: 'its session is closed',
  dropped: {
    expired: 'Message to *{to}* dropped: {machine} unreachable for {days} days', identity: 'Message to *{to}* dropped: {machine}’s new identity was accepted without sending it',
    removed: 'Message to *{to}* dropped: {machine} was removed from your machines'
  },
  peer: { idle: '*{name}* finished its turn', exited: 'Session *{name}* closed', unavailable: 'No idle notice to expect from *{name}*', expired: 'No longer waiting for *{name}*: the subscription expired' },
  another: 'another session',
  delivery: (n, status) => `${n > 1 ? `${n} messages` : 'Message'} to *{to}* ${{
    held: `held: ${n > 1 ? 'they wait' : 'it waits'} for approval`, denied: 'not delivered: denied by its user', expired: 'not delivered: never approved',
    refused: `not delivered: the session refuses ${n > 1 ? 'them' : 'it'}`, dropped: 'not delivered: dropped by its inbox', delivered: 'delivered after approval', unknown: ': delivery notice'
  }[status]}`,
  task: {
    given: '*Task given* by {by}', givenTo: '*Task given* to {to}', done: '{by} *finished* the task', refused: '{by} *refused* the task', cancelled: '{by} *cancelled* the task',
    passed: '{by} *passed to {to}* the task', answered: 'You *answered*', whole: 'Read the whole result', wholeAnswer: 'Read the whole answer'
  },
  reminder: n => `Reminder from Ledge: *${n} task${n > 1 ? 's' : ''}* still open`, taken: 'in progress', toTake: 'to take',
  lost: 'Result lost: the task given to *{to}* expired on {machine}', abandoned: 'Task abandoned: *{title}*',
  pr: 'You *handed over the PR* {ref}', mr: 'You *handed over the MR* {ref}',
  handover: '*Relief requested*', handoverTitle: 'A new session will take over',
  handoverBody: (p, self) => `${p === undefined ? 'Context almost full.' : `Context ${p}% full.`} ${self} writes its report first.`,
  relief: '*Relief*', reliefTitle: of => `Taking over from ${of}`, readReport: 'Read the report',
  brief: '*First instruction*', readBrief: 'Read the instruction',
  limit: 'Usage limit reset, *work resumes*',
  job: {
    done: '*{name}*: done', failed: '*{name}*: failed', failedCode: '*{name}*: failed (code {code})', stopped: '*{name}*: stopped', other: '*{name}*',
    agent: 'Subagent *{name}*', agentDone: 'Subagent *{name}*: done', agentFailed: 'Subagent *{name}*: failed', agentStopped: 'Subagent *{name}*: stopped',
    agentWaiting: 'Subagent *{name}*: waiting for one of its commands', watchEnded: '*{name}*, watch ended', watchFailed: '*{name}*: watch failed',
    stoppedMany: n => (n > 1 ? `*${n} background commands*: stopped` : '*Background command*: stopped'),
    previous: () => 'Stopped with the previous session.', background: 'Command run in the background', many: '*{n} commands* done in the background', unnamed: 'Background work'
  },
  rig: {
    compaction: 'OpenRig prepares a summary: context *{percent}%* full', manual: 'OpenRig prepares a summary, *asked for by hand*',
    compactionDetail: min => `OpenRig asks the agent to note where it stands, then to wait.${min === undefined ? '' : ` It has ${min} minute${min > 1 ? 's' : ''}.`}`,
    compacted: 'Context summarised by OpenRig, *work resumes next*', restore: 'OpenRig asks the agent to *pick up where it was*', restoreDetail: 'The agent first reads again what it noted before the summary.',
    wake: n => `OpenRig wakes the agent: *${n} request${n > 1 ? 's' : ''}* still open`, seat: 'Seat assigned: *{role}*, rig {rig}'
  },
  unknown: 'Ledge: *{text}*'
};
const WORDS: Record<CardLang, Words> = { fr, en };

/** The days of a schedule as the daemon writes them, in the screen's language. */
const DAYS_EN: [RegExp, string][] = [[/\btous les jours\b/, 'every day'], [/\bune semaine sur deux, semaine du /, 'every other week, week of '], [/\bune fois : /, 'once: '],
  [/\blun\b/g, 'mon'], [/\bmar\b/g, 'tue'], [/\bmer\b/g, 'wed'], [/\bjeu\b/g, 'thu'], [/\bven\b/g, 'fri'], [/\bsam\b/g, 'sat'], [/\bdim\b/g, 'sun']];
const schedule = (s: string, lang: CardLang): string => capital(lang === 'fr' ? s : DAYS_EN.reduce((t, [re, to]) => t.replace(re, to), s));

const opensOf = (w: Words, target: CardTarget | undefined) => target && { opens: { target, label: { routine: w.openRoutine, task: w.openTask, pr: w.openPr }[target.kind] } };

function decisionFace(c: DecisionCard, w: Words, lang: CardLang, self: string): CardFace {
  const face = (icon: CardIcon, tone: CardTone, head: Rich, title: string, more: Omit<CardFace, 'shape' | 'icon' | 'tone' | 'head' | 'title'> = {}): CardFace =>
    ({ shape: 'card', icon, tone, head, title, ...more, ...('opens' in c ? opensOf(w, c.opens) : {}) });
  const by = 'by' in c && c.by !== undefined ? who(c.by) : self;
  const said = (body: string | undefined) => (body ? { body } : {});
  switch (c.type) {
    case 'routineAnswer': {
      if (c.answer === 'refused') return face('clock', 'bad', rich(c.change ? w.routine.refusedChange : w.routine.refused), c.name, { body: c.change ? w.routine.unchanged : w.routine.notPlanned, quiet: true });
      const when = c.days ?? c.when;
      return face('clock', 'ok', rich(c.change ? w.routine.approvedChange : w.routine.approved), c.name, { ...(when ? { body: schedule(when, lang), quiet: true } : {}), ...(c.hours ? { chips: c.hours } : {}) });
    }
    case 'taskGiven': return c.to !== undefined ? face('out', 'task', rich(w.task.givenTo, { to: who(c.to) }), c.title) : face('task', 'task', rich(w.task.given, { by }), c.title, said(c.note));
    case 'taskDone': return face('check', 'ok', rich(w.task.done, { by }), c.title, { ...said(c.result), ...(c.cut && c.opens?.kind === 'task' ? { fold: { label: w.task.whole, task: c.opens.id } } : {}) });
    case 'taskRefused': return face('x', 'bad', rich(w.task.refused, { by }), c.title, said(c.reason));
    case 'taskCancelled': return face('x', 'muted', rich(w.task.cancelled, { by }), c.title, said(c.reason));
    case 'taskPassed': return face('out', 'task', rich(w.task.passed, { by, to: who(c.to) }), c.title, said(c.note));
    case 'answered': return face('reply', 'accent', rich(w.task.answered), c.title, { ...said(c.answer), ...(c.cut && c.opens?.kind === 'task' ? { fold: { label: w.task.wholeAnswer, task: c.opens.id } } : {}) });
    case 'prGiven': return face('pr', 'info', rich(c.ref.startsWith('!') ? w.mr : w.pr, { ref: c.ref }), c.title, said(c.order));
    case 'handover': return face('hand', 'warn', rich(w.handover), w.handoverTitle, { body: w.handoverBody(c.percent, self), quiet: true });
    case 'relief': return face('hand', 'info', rich(w.relief), w.reliefTitle(who(c.of)), { fold: { label: w.readReport, text: c.report } });
    case 'brief': return face('star', 'accent', rich(w.brief), c.role, { ...said(c.lead), ...(c.text ? { fold: { label: w.readBrief, text: c.text } } : {}) });
  }
}

/** The end of a path, as the mockup shows an output file: « tasks/b7x.output ». */
const shortFile = (path: string): string => path.split('/').filter(Boolean).slice(-2).join('/');
/** How many lines of what a watch saw stay in sight. */
const SEEN_LINES = 2;

function jobFace(c: JobLine, w: Words): LineFace {
  const j = w.job, agent = c.about === 'agent', watch = c.about === 'monitor';
  const tone: CardTone = c.state === 'done' ? 'ok' : c.state === 'failed' ? 'bad' : c.state === 'stopped' ? 'warn' : c.state === 'ended' || c.state === 'other' ? 'muted' : 'info';
  const icon: CardIcon = agent ? 'bot' : watch ? 'eye' : c.state === 'done' ? 'check' : c.state === 'failed' ? 'x' : c.state === 'stopped' ? 'stop' : 'info';
  const name = c.name ?? '';
  const head = !c.about ? rich(j.other, { name: c.summary || j.unnamed })
    : c.name === undefined ? rich(j.stoppedMany(c.count ?? 1))
    : agent ? rich({ done: j.agentDone, failed: j.agentFailed, stopped: j.agentStopped, waiting: j.agentWaiting, event: j.agent, ended: j.agentDone, other: j.agent }[c.state], { name })
    : watch ? rich(c.state === 'failed' ? j.watchFailed : c.state === 'ended' ? j.watchEnded : j.other, { name })
    : rich(c.state === 'done' ? j.done : c.state === 'failed' ? (c.code === undefined ? j.failed : j.failedCode) : c.state === 'stopped' ? j.stopped : j.other, { name, code: c.code ?? '' });
  const seen = c.event?.split('\n').filter(l => l.trim()) ?? [];
  const detail: NonNullable<LineFace['detail']> = [];
  if (c.previous) detail.push({ text: j.previous(agent ? 'agent' : 'command', c.count ?? 1) });
  if (seen.length > SEEN_LINES) detail.push(...seen.slice(SEEN_LINES).map(text => ({ text })));
  if (c.state === 'failed' && !watch) { if (c.about === 'command') detail.push({ text: j.background }); if (c.output) detail.push({ text: shortFile(c.output), code: true }); }
  return { shape: 'line', icon, tone, head, ...(seen.length ? { second: seen.slice(0, SEEN_LINES).join('\n') } : {}), ...(detail.length ? { detail } : {}) };
}

function lineFace(c: EventLine, w: Words, lang: CardLang): LineFace {
  const face = (icon: CardIcon, tone: CardTone, head: Rich, detail?: (string | undefined)[], code?: true): LineFace => {
    const d = (detail ?? []).filter((x): x is string => !!x).map(text => ({ text, ...(code ? { code } : {}) }));
    return { shape: 'line', icon, tone, head, ...(d.length ? { detail: d } : {}), ...('opens' in c ? opensOf(w, c.opens) : {}) };
  };
  const quoted = (q: string | undefined) => q && (lang === 'fr' ? `« ${q} »` : `“${q}”`);
  switch (c.type) {
    case 'routineRun': return face('clock', c.late ? 'warn' : 'info', rich(c.late ? w.routine.late : w.routine.run, { name: c.name, slot: c.slot }), [c.text]);
    case 'undelivered': {
      const why = c.why === 'ended' ? w.ended : c.reason;
      return face('warn', 'warn', rich(why ? w.undelivered : w.undeliveredPlain, { to: who(c.to), why: why ?? '' }), [quoted(c.quote)]);
    }
    case 'dropped': return face('warn', 'warn', rich(w.dropped[c.code], { to: who(c.to), machine: c.machine, days: c.days ?? 0 }), [quoted(c.quote)]);
    case 'peer': return face(c.notice === 'idle' ? 'check' : 'info', c.notice === 'idle' ? 'ok' : c.notice === 'exited' ? 'muted' : 'warn', rich(w.peer[c.notice], { name: c.name ? who(c.name) : w.another }), [c.summary]);
    case 'delivery': return face(c.status === 'delivered' ? 'mail' : 'warn', c.status === 'delivered' || c.status === 'unknown' ? 'muted' : 'warn', rich(w.delivery(c.count, c.status), { to: c.to.length ? c.to.map(who).join(', ') : w.another }));
    case 'reminder': return face('task', 'warn', rich(w.reminder(c.tasks.length)), c.tasks.map(t => `${t.title}, ${t.taken ? w.taken : w.toTake}`));
    case 'taskLost': return face('warn', 'warn', rich(w.lost, { to: who(c.to), machine: c.machine }));
    case 'taskDropped': return face('warn', 'warn', rich(w.abandoned, { title: c.title }), [c.reason && capital(c.reason)]);
    case 'job': return jobFace(c, w);
    case 'jobs': return face('check', 'ok', rich(w.job.many, { n: c.names.length }), c.names);
    case 'limitReset': return face('gauge', 'ok', rich(w.limit));
    case 'rigCompaction': return face('rig', 'info', c.percent === undefined ? rich(w.rig.manual) : rich(w.rig.compaction, { percent: c.percent }), [w.rig.compactionDetail(c.minutes)]);
    case 'rigCompacted': return face('rig', 'ok', rich(w.rig.compacted));
    case 'rigRestore': return face('rig', 'info', rich(w.rig.restore), [w.rig.restoreDetail]);
    case 'rigWake': return face('rig', 'warn', rich(w.rig.wake(c.count)), c.rows, true);
    case 'rigSeat': return face('rig', 'muted', rich(w.rig.seat, { role: c.role, rig: c.rig }));
    case 'unknown': return face('info', 'muted', rich(w.unknown, { text: c.text }));
  }
}

/** A card as it is shown. `self`: the agent whose thread this is. */
export function faceOf(c: ChatCard, lang: CardLang, self: string): Face {
  const w = WORDS[lang];
  if (c.shape === 'card') return decisionFace(c, w, lang, self);
  if (c.shape === 'line') return lineFace(c, w, lang);
  if (c.type === 'command') return { shape: 'bubble', type: 'command', text: c.text };
  const to = c.toProject ? w.toProject(c.toProject) : c.to?.length ? w.toList(list(c.to, lang)) : undefined;
  return { shape: 'bubble', type: c.type, ...(c.type === 'message' ? { from: who(c.from) } : {}), ...(to ? { to } : {}), text: c.text };
}

/** A sentence without its strong parts marked: an accessible name, a tooltip. */
export const plainOf = (r: Rich): string => r.map(p => (typeof p === 'string' ? p : p.b)).join('');
