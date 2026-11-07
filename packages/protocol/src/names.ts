/** The bots' first names, in the order they are handed out. Shared so the overlay can offer a free one before launching. */
export const NAMES: readonly string[] = [
  'Otto', 'Pim', 'Nova', 'Bix', 'Lu', 'Max', 'Ida', 'Rex', 'Zoe', 'Kit',
  'Ari', 'Bo', 'Cal', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jax',
  'Kai', 'Lio', 'Mo', 'Nia', 'Oz', 'Pax', 'Quin', 'Rae', 'Sol', 'Tad',
  'Uma', 'Vic', 'Wyn', 'Xen', 'Yan', 'Zia', 'Abe', 'Bea', 'Cy', 'Dot',
  'Eva', 'Fin', 'Gil', 'Hen', 'Iro', 'Jo', 'Kip', 'Lex', 'Mia', 'Ned',
  'Ola', 'Pat', 'Rio', 'Sam', 'Tia', 'Ulf', 'Val', 'Wes', 'Yui', 'Zed',
  'Ash', 'Bry', 'Cleo', 'Dax'
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** Names a new session must not take. A session that has ended, and one that has been archived, keeps the name on its
 *  own record and releases it. Counting every past session used up the 64 names and every new one was « Otto-N ». */
export function namesInUse(sessions: Iterable<{ name: string; state: string; archivedAt?: string }>): string[] {
  return [...sessions].filter(s => s.state !== 'exited' && s.archivedAt === undefined).map(s => s.name);
}

/** True when `name` is taken, or a numbered session (`Otto-2`) already holds that base name. */
export function nameTaken(taken: Iterable<string>, name: string): boolean {
  const used = new Set(taken);
  if (used.has(name)) return true;
  const prefix = `${name}-`;
  for (const u of used) if (u.startsWith(prefix) && /^\d+$/.test(u.slice(prefix.length))) return true;
  return false;
}

/** What a fresh launch should ask for. A suggestion of a base a numbered session already holds (`Otto` while `Otto-2`
 *  is live) is dropped, so the next list name is chosen. An exact clash is kept and suffixed (`Otto` → `Otto-2`). */
export function openName(taken: Iterable<string>, preferred?: string): string | undefined {
  const wanted = preferred?.trim();
  if (!wanted) return undefined;
  const base = cap(wanted);
  const used = new Set(taken);
  if (used.has(base)) return preferred;
  if (nameTaken(used, base)) return undefined;
  return preferred;
}

/** The first free name, or the preferred one (capitalized, suffixed `-2`, `-3`… while that exact name is taken).
 *  With no preference, a numbered session holds its base name: `Otto-2` leaves `Otto` for the session that has it and
 *  the next launch takes `Pim`. */
export function pickName(taken: Iterable<string>, preferred?: string): string {
  const used = new Set(taken);
  const freeExact = (n: string) => !used.has(n);
  const wanted = preferred?.trim();
  if (wanted) {
    const base = cap(wanted);
    // The exact name stays with the session that has it, even while `Otto-2` is live. A fresh launch drops that
    // suggestion (`openName`) before it gets here. An exact clash still suffixes.
    if (freeExact(base)) return base;
    for (let i = 2; ; i++) if (freeExact(`${base}-${i}`)) return `${base}-${i}`;
  }
  const first = NAMES.find(n => !nameTaken(used, n));
  if (first) return first;
  for (let i = 2; ; i++) if (freeExact(`${NAMES[0]}-${i}`)) return `${NAMES[0]}-${i}`;
}
