import { SessionName } from '@ledge/ui/ui/SessionName';

/** A last word up to this long is kept whole at the end of a name cut in its middle; of a longer one, its last letters. */
const END_MAX = 14, END_CUT = 6;
/** A name this long fits on the line of an agent of the map. */
const ONE_LINE = 13;

/** Where a name is cut when it has no room: its start gives way, its end stays. Agents are named « Constructeur-Atelier »: the end tells them apart. */
export function cutName(name: string): [start: string, end: string] {
  const at = Math.max(name.lastIndexOf('-'), name.lastIndexOf(' '), name.lastIndexOf('_')) + 1, last = name.length - at;
  const from = at > 0 && last > 0 && last <= END_MAX ? at : Math.max(0, name.length - END_CUT);
  return [name.slice(0, from), name.slice(from)];
}

/** A name on two lines, parted after the hyphen or the space that leaves the shortest lines; null when it stays on one. */
export function twoLines(name: string): [string, string] | null {
  if (name.length <= ONE_LINE) return null;
  let best = 0;
  for (const m of name.matchAll(/[-\s_]+/g)) {
    const at = m.index + m[0].length, long = (i: number) => Math.max(i, name.length - i);
    if (m.index > 0 && at < name.length && (best === 0 || long(at) < long(best))) best = at;
  }
  return best ? [name.slice(0, best), name.slice(best)] : null;
}

/** A name on one line, cut in its middle when it has no room. Read whole by a screen reader. */
export function NameCut({ name }: { name: string }) {
  const [start, end] = cutName(name);
  if (name.length <= END_CUT || !start) return <>{name}</>;
  return (
    <span className="relative flex min-w-0 max-w-full">
      <span className="sr-only">{name}</span>
      <span aria-hidden="true" className="min-w-0 truncate whitespace-pre" data-cut={start} />
      <span aria-hidden="true" className="max-w-full flex-none truncate whitespace-pre" data-cut={end} />
    </span>
  );
}

/** How a session is called in a list and in a head, on one line: its nickname then its name, or its name alone, cut in its middle. */
export const AgentTitle = ({ session }: { session: { name: string; label?: string | undefined } }) =>
  session.label ? <SessionName session={session} nameClassName="font-normal text-muted" /> : <NameCut name={session.name} />;
