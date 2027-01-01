import { cleanTopic } from '@ledge/protocol';
import { ledgeMessages, onlyPaste } from './crossSession.js';

/*
 * What a session's topic may be made of. Ledge and the harness frame in tags what they type into a prompt: none of it is the
 * person's words, and no tag is ever shown in a list, on the island or on the phone.
 */

// A Ledge name is taken whole: trying its shorter forms would make a long one slow to refuse.
const TAG = '(?:ledge-[a-z][\\w-]*(?![\\w-])|(?:cross-session-message|agent-message|task-notification|system-reminder)\\b)';
const ANY = new RegExp(`<(/?)(${TAG})[^<>]*>`, 'gi');
/** A frame that opens the text and lost its closing tag (the text was cut). */
const OPEN = new RegExp(`^\\s*<${TAG}[\\s\\S]*$`, 'i');
const LONE = new RegExp(`</?${TAG}[^<>]*(?:>|$)`, 'gi');

/** The text without the frames that have their closing tag. The tags are listed once, so a prompt of any length is read to its
 *  end: the person's words may come after a very long paste. */
function withoutWhole(text: string): string {
  const tags = [...text.matchAll(ANY)].map(m => ({ at: m.index, end: m.index + m[0].length, close: m[1] === '/', name: m[2]!.toLowerCase() }));
  const next = new Map<string, number>();
  const closedAt = new Array<number | undefined>(tags.length);
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i]!;
    if (t.close) next.set(t.name, t.end); else closedAt[i] = next.get(t.name);
  }
  let out = '', from = 0;
  tags.forEach((t, i) => {
    const end = closedAt[i];
    if (end === undefined || t.at < from) return;
    out += `${text.slice(from, t.at)} `; from = end;
  });
  return out + text.slice(from);
}

/** The text without these frames: what the person wrote around them, '' when there is nothing else. */
export function withoutFrames(text: string): string {
  return withoutWhole(text).replace(OPEN, '').replace(LONE, ' ').trim();
}

/** The person's words in a prompt, as a topic; '' when it holds none. */
export const personTopic = (prompt: string): string => cleanTopic(withoutFrames(onlyPaste(prompt)));

const ROUTINE = /^\s*<ledge-routine\b([^<>]*)(?:>([\s\S]*?)(?:<\/ledge-routine>\s*)?)?$/;
/** What a long message says of itself after its first words, and whom a group message went to. */
const POINTER = /(?: …)? \[message de \d+ caractères, \d+ lignes? : lis-le en entier avec ledge read [^\]]*\]$/;
const GROUP = /^\(à (?:tout le projet |(?![a-zà-ÿ]))(?:[^()\n]|\([^()\n]*\)){1,300}\)\s+/;

const routineName = (attrs: string): string => cleanTopic(/ name="([^"]*)"/.exec(attrs)?.[1] ?? '');

/** The first line of a routine's or another session's words, as a topic for want of the person's; '' for anything else. */
export function agentTopic(prompt: string): string {
  const text = onlyPaste(prompt);
  const line = (s: string) => cleanTopic(withoutFrames(s.replaceAll(' ⏎ ', '\n')));
  const routine = ROUTINE.exec(text);
  // An answer to a routine the session asked for (« Activer ») is not its work.
  if (routine) return / answer="/.test(routine[1]!) ? '' : line(routine[2] ?? '') || routineName(routine[1]!);
  const message = ledgeMessages(text)?.[0];
  return message ? line(message.text.replace(POINTER, '').replace(GROUP, '')) : '';
}

/** A topic an earlier version kept with its tags, cut to one line: what it can still say, '' when that is nothing. Such a line
 *  holds little more than the tag: of a routine its name, and of a message only Ledge's note to the agent. */
export function keptTopic(topic: string): string {
  const bare = topic.replace(/^<pasted_content\b[^<>]*>?\s*/i, '');
  return withoutFrames(bare) || routineName(ROUTINE.exec(bare)?.[1] ?? '');
}
