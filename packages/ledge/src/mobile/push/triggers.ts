import { createHash } from 'node:crypto';
import { pendingKey, type DecidedBy, type HumanAsk, type MergeEnd, type PushPayload, type Session, type Task } from '@ledge/protocol';

const TAG_MAX = 32;
const TITLE_MAX = 80;
const BODY_MAX = 120;
const NAME_MAX = 100;
/** Codex's stock request text says nothing: the notification shows the command instead. */
const GENERIC_REASONS = new Set(['Allow the requested shell command?']);

/** The push service validates the topic as url-base64: anything else would make every send fail. */
export const safeTag = (s: string): string => s.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, TAG_MAX);

/** At most `n` UTF-16 units (the schema counts those), cut between characters, never inside a surrogate pair. */
export function cut(s: string, n: number): string {
  if (s.length <= n) return s;
  let out = '';
  for (const ch of s) {
    if (out.length + ch.length > n - 1) break;
    out += ch;
  }
  return `${out}…`;
}

function requestBody(s: Session): string {
  const p = s.pending!;
  const text = p.text.trim();
  if (GENERIC_REASONS.has(text) && p.body?.trim()) return p.body.trim();
  return text;
}

/**
 * What the phone should be told about this change of a session, or nothing: a new request or question. A turn that ended
 * is no longer a push of its own. Pure.
 */
export function pushFor(before: Session | undefined, after: Session, all: readonly Session[]): PushPayload | null {
  const badge = Math.min(999, all.filter(s => s.pending).length);
  const tag = safeTag(after.id);
  const p = after.pending;
  if (p && (!before?.pending || pendingKey(p) !== pendingKey(before.pending))) {
    const url = `/#/request/${encodeURIComponent(after.id)}/${encodeURIComponent(pendingKey(p))}`;
    // Ledge speaks for every session: the title is Ledge's, the body names the session.
    if (p.kind === 'question') return { v: 1, kind: 'question', title: 'Ledge', name: cut(after.name, NAME_MAX), body: cut(`${after.name} · ${p.text.trim()}`, BODY_MAX), url, badge, tag };
    return { v: 1, kind: 'request', title: 'Ledge', name: cut(after.name, NAME_MAX), body: cut(`${after.name} · ${requestBody(after)}`, BODY_MAX), url, badge, tag };
  }
  return null;
}

/**
 * A request or question that left without another one in its place: the push that replaces its notification on the
 * devices that got it. `by` names who answered, when the daemon knows (a decision it typed); else the body says nothing.
 */
export function resolvedFor(before: Session | undefined, after: Session, all: readonly Session[], by?: DecidedBy | null): PushPayload | null {
  if (!before?.pending || after.pending) return null;
  const badge = Math.min(999, all.filter(s => s.pending).length);
  const body = !by ? '' : by.kind === 'pc' ? 'sur le PC' : cut(`sur ${by.name}`, BODY_MAX);
  return { v: 1, kind: 'resolved', title: cut(`${after.name} · traitée`, TITLE_MAX), name: cut(after.name, NAME_MAX), body, url: `/#/thread/${encodeURIComponent(after.id)}`, badge, tag: safeTag(after.id) };
}

/** A decision a session just put to the user (`ledge task give ledge …`): it opens that session's thread, whose foot answers it
 *  (#40 D2, docs/mockups/ledge-remove-chat-d1-d3-d6.html, card 8). */
export function decisionPayload(t: Task, badge: number): PushPayload {
  return {
    v: 1, kind: 'decision', title: cut(`${t.giverName} attend votre décision`, TITLE_MAX), name: cut(t.giverName, NAME_MAX), body: cut(t.title.trim(), BODY_MAX),
    url: `/#/thread/${encodeURIComponent(t.giver)}`, badge: Math.max(0, Math.min(999, badge)), tag: safeTag(t.id)
  };
}

/** A problem of the issue watch, such as a team that did not come back (docs/mockups/ledge-issue-cards.html, 6 A). It opens the Rigs
 *  tab, where its news waits. `scope`: the watch, so that two repositories' problems do not replace each other. */
export function issueAlertPayload(text: string, scope: string, key: string, badge: number): PushPayload {
  return { v: 1, kind: 'request', title: 'Ledge', name: 'Ledge', body: cut(text.trim(), BODY_MAX), url: '/#/rigs', badge: Math.max(0, Math.min(999, badge)), tag: safeTag(`issues-${createHash('sha256').update(scope).digest('hex').slice(0, 8)}-${key}`) };
}

/**
 * A question of a rig, whatever its priority, pushed at once: titled « Ledge », the body
 * names the seat, and it opens the ask itself, « Retour » leading to the Rigs tab's requests (#40 D1, card 8). A question with options
 * asks; one without is still a request to read.
 */
export function rigAskPayload(a: HumanAsk, badge: number): PushPayload {
  const kind = a.questions.some(q => q.answer === null) ? 'question' : 'request';
  return {
    v: 1, kind, title: 'Ledge', name: cut(a.from.seat, NAME_MAX), body: cut(`${a.from.seat} · ${a.summary.trim()}`, BODY_MAX),
    url: `/#/ask/${encodeURIComponent(a.id)}`, badge: Math.max(0, Math.min(999, badge)), tag: safeTag(`ask-${a.id}`)
  };
}

/** Why a merge asked for ahead was given up, in the words the owner approved (2026-12-31). */
const MERGE_WHY: Record<string, (e: MergeEnd) => string> = {
  pipeline: () => 'Le pipeline a échoué.', conflict: () => 'Un conflit est apparu.', commented: e => `${e.who ?? 'Quelqu’un'} a écrit un commentaire.`,
  moved: () => 'Un nouveau commit est arrivé.', closed: () => 'La demande a été fermée.', expired: () => 'Rien n’a bougé depuis 7 jours.'
};
/** How a merge asked for ahead ended (« Fusionner ensuite »): said once, it opens the request. Never the words of a comment. */
export function mergeEndPayload(e: MergeEnd, badge: number): PushPayload {
  const why = e.reason ? MERGE_WHY[e.reason]?.(e) : undefined;
  const text = e.outcome === 'merged' ? `${e.ref} est fusionnée`
    : e.reason === 'forge' ? `${e.ref} : ${e.forge === 'gitlab' ? 'GitLab n’a pas confirmé la fusion : vérifie la MR.' : 'GitHub n’a pas confirmé la fusion : vérifie la PR.'}`
    : `Fusion annulée : ${e.ref}${why ? `. ${why}` : ''}`;
  return { v: 1, kind: 'point', title: 'Ledge', body: cut(e.title ? `${text}\n${e.prId.slice(e.prId.lastIndexOf('/') + 1).split('#')[0]} · ${e.title}` : text, BODY_MAX), url: `/#/prs/${encodeURIComponent(e.prId)}`, badge: Math.max(0, Math.min(999, badge)), tag: safeTag(e.id) };
}
