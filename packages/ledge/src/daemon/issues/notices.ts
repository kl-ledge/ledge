import type { Problem, SeatState } from './health.js';
import { oneLine } from './brief.js';

/**
 * What the issue watch tells the owner when work does not move: what stopped, how many issues wait, what to do. French, since
 * the daemon knows no language. A text names issues by number only: never a title.
 */

const waiting = (origin: string, numbers: number[]): string => {
  const list = numbers.map(n => `#${n}`).join(', ');
  return `${numbers.length} ${numbers.length > 1 ? 'issues attendent' : 'issue attend'} sur ${origin} (${list})`;
};
export const rigOf = (seat: string): string => seat.slice(seat.indexOf('@') + 1);
const startRig = (seat: string): string => `rig up ${rigOf(seat)} --existing --yes`;
/** How to start a stopped seat; `alone` when other seats of its rig are live. */
const restart = (seat: string, alone: boolean): string => `Pour le relancer : ${alone ? `rig launch ${rigOf(seat)} ${seat}` : startRig(seat)}`;
const again = (seat: string): string => `Le siège ${seat} peut de nouveau recevoir des issues.`;

/** Why the owner is told of a stopped rig: the watch asks nobody, only this seat is stopped, there is nobody to ask, or the
 *  request did not help. */
export type StoppedWhy = 'no-wake' | 'seat-only' | 'no-coordinator' | 'not-asked' | 'not-back';
const STOPPED: Record<StoppedWhy, string> = {
  'no-wake': 'Cette surveillance est réglée pour ne pas le relancer.',
  'seat-only': 'Ledge ne le demande pas au coordinateur, qui ne relance que des rigs entièrement arrêtés.',
  'no-coordinator': 'Le coordinateur de Ledge ne tourne pas : personne ne peut le relancer à ta place.',
  'not-asked': 'OpenRig n’a pas pris la demande de relance que Ledge fait au coordinateur depuis plus de 30 minutes.',
  'not-back': 'Ledge a demandé au coordinateur de le relancer il y a plus de 30 minutes, et il n’est pas revenu.'
};
export const stopped = (origin: string, seat: string, numbers: number[], why: StoppedWhy, alone: boolean): Problem => ({
  key: 'seat',
  text: `${waiting(origin, numbers)} : ${alone ? `le siège ${seat} est arrêté, et le reste du rig tourne` : `le rig ${rigOf(seat)} est arrêté`}.\n` +
    `${STOPPED[why]}\n${restart(seat, alone)}`,
  cleared: again(seat)
});

/** Issues held too long by a seat whose state usually settles by itself. */
export const stuck = (origin: string, seat: string, numbers: number[], why: string): Problem => ({
  key: 'seat:held',
  text: `${waiting(origin, numbers)} depuis plus de 30 minutes : ${oneLine(why)}.\n` +
    `Ledge réessaie à chaque passage. Pour voir l’état du rig : rig ps --nodes --rig ${rigOf(seat)}`,
  cleared: again(seat)
});

/** Issues held too long for a cause of their own, whatever the seat does. `todo` says what the owner can look at. */
export const stuckIssues = (origin: string, key: string, numbers: number[], why: string, todo: string): Problem => ({
  key,
  text: `${waiting(origin, numbers)} depuis plus de 30 minutes : ${oneLine(why)}.\nLedge réessaie à chaque passage. ${todo}`,
  cleared: numbers.length > 1 ? `Les issues ${numbers.map(n => `#${n}`).join(', ')} de ${origin} n’attendent plus.`
    : `L’issue #${numbers[0]} de ${origin} n’attend plus.`
});

const held = (origin: string, numbers: number[]): string => (numbers.length ? `\n${waiting(origin, numbers)}.` : '');

export const absent = (origin: string, seat: string, numbers: number[]): Problem => ({
  key: 'seat:absent',
  text: `${origin} : siège introuvable, ${seat} n’est pas dans le rig ${rigOf(seat)}.${held(origin, numbers)}\n` +
    `Choisis un autre siège : ledge issues edit ${origin} --to <siège>`,
  cleared: again(seat)
});

/** OpenRig goes on saying so until the seat's next turn, and restores only a rig that is stopped. */
export const refused = (origin: string, seat: string, numbers: number[], why: 'auth' | 'billing'): Problem => ({
  key: `seat:${why}`,
  text: (why === 'auth' ? `Le siège ${seat} s’est arrêté : son agent n’est plus connecté à son compte.`
    : `Le siège ${seat} s’est arrêté : le compte de son agent a un problème de facturation.`) + held(origin, numbers) +
    `\n${why === 'auth' ? 'Reconnecte cet agent' : 'Règle l’abonnement ou le crédit de ce compte'} sur la machine où tourne Ledge, ` +
    `puis écris-lui n’importe quel message : rig send ${seat} reprends\n` +
    `Ou relance tout son rig, ce qui arrête d’abord ses autres sièges : rig down ${rigOf(seat)}, puis ${startRig(seat)}`,
  cleared: again(seat)
});

/** Why a seat cannot take an issue the owner gives by hand; undefined when it can. One stopped on its account can: the owner
 *  chose it, and the row waits. */
export function notNow(origin: string, seat: string, s: SeatState, alone: boolean): string | undefined {
  switch (s.state) {
    case 'running': case 'refused': return undefined;
    case 'absent': return absent(origin, seat, []).text;
    case 'stopped': return `Le siège ${seat} est arrêté.\n${restart(seat, alone)}`;
    case 'starting': return `Le siège ${seat} n’a pas fini de démarrer. Réessaie dans un instant.`;
    case 'unreadable': return `OpenRig ne dit pas l’état du siège ${seat}.\nPour voir l’état du rig : rig ps --nodes --rig ${rigOf(seat)}`;
  }
}
export const SIGNED_OUT = 'Claude n’est plus connecté, et ce siège l’utilise. Lance claude puis /login sur la machine où tourne Ledge.';

export const unread = (origin: string, kind: 'missing' | 'unauthenticated' | 'error', error: string): Problem => ({
  key: 'gh',
  text: `Les issues de ${origin} ne sont plus lues depuis plus de 30 minutes : ${oneLine(error)}.\n` +
    'Les nouvelles attendent, sans être perdues. ' + {
      missing: 'Installe gh sur la machine où tourne Ledge.',
      unauthenticated: 'Connecte gh sur la machine où tourne Ledge : gh auth login',
      error: `Vérifie que gh lit ce dépôt : gh repo view ${origin.split('/').slice(1).join('/')}`
    }[kind],
  cleared: `Les issues de ${origin} sont de nouveau lues.`
});

/** `oldest`: the oldest issue the read reached. Its end is no news: Ledge then leaves the older ones to the owner. */
export const tooMany = (origin: string, oldest: number | undefined): Problem => ({
  // A later read cut short elsewhere leaves out other issues: it is another problem.
  key: `pages:${oldest ?? 0}`,
  text: `Trop d’issues et de PR sur ${origin} pour tout lire en un passage : ` +
    `${oldest === undefined ? 'aucune issue n’a été atteinte' : `celles d’avant #${oldest} ne sont pas lues`}.\n` +
    `Celles qui ont été lues sont traitées. Ledge ne reviendra pas sur les plus anciennes : regarde-les sur GitHub, et donne-les avec : ` +
    `ledge issues give ${origin} <numéro>`
});

/** What `add` says of the issues open before it. `more`: older ones may not have been read. */
export function leftOut(origin: string, numbers: number[], more: boolean): string {
  const n = numbers.length, one = n === 1 && !more;
  return `${more ? `Au moins ${n}` : n} ${n > 1 ? 'issues déjà ouvertes ne seront pas données d’elles-mêmes' : 'issue déjà ouverte ne sera pas donnée d’elle-même'}. ` +
    `Pour ${one ? 'la donner' : 'en donner une'} : ledge issues give ${origin} ${one ? numbers[0] : '<numéro>'}`;
}

export const stale = (origin: string, seat: string, n: number, hours: number): Problem => ({
  key: `stale:${n}`,
  text: `L’issue #${n} de ${origin}, donnée à ${seat}, n’est toujours pas prise après ${hours.toLocaleString('fr-FR')} h.\n` +
    `Le siège est peut-être bloqué : rig ps --nodes --rig ${rigOf(seat)}`,
  cleared: `L’issue #${n} de ${origin} a été prise ou close.`
});

export const gone = (origin: string, n: number, qitem: string): string =>
  `OpenRig n’a plus la ligne de l’issue #${n} de ${origin} (${qitem}) : Ledge ne la suit plus.\n` +
  'Il ne la redonnera pas, car le travail a pu être fait. Regarde sur GitHub où elle en est, et vois avec le siège s’il en reste.';

export const skipped = (origin: string, n: number, author: string): string =>
  `L’issue #${n} de ${origin} est laissée de côté : son auteur, @${oneLine(author) || '?'}, n’est pas collaborateur du dépôt.\n` +
  `Pour la donner quand même : ledge issues give ${origin} ${n}`;

export const unreadableState = (path: string, error: string): string =>
  `La surveillance des issues est arrêtée : son fichier ${path} est illisible (${error}).\n` +
  'Aucune issue n’est lue ni donnée. Répare ce fichier ou remets une copie, puis redémarre le daemon de Ledge.';

export const unwritten = (path: string, error: string): string =>
  `Ledge ne peut pas écrire ${path} (${oneLine(error)}) : aucune issue n’est donnée ni demandée, pour ne rien donner deux fois.\n` +
  'Libère de la place sur le disque ou rends ce fichier accessible en écriture.';
