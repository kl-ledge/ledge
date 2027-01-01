// Where the agents of one project stand on the phone's map. Pure: the same agents and links give the same map.

export interface Spot { x: number; y: number }
/** Two agents that talk. */
export interface Link { a: string; b: string }

/** The box of an agent: its round at the top, then its name and its state on three lines, two of them for a long name. In the map's own
 *  unit, a pixel at the usual size of text (Zone.tsx), as every measure here. */
export const NODE_W = 140, NODE_H = 146;
/** The avatar with its ring, and its centre from the top of the box. */
export const AVATAR = 72, FACE_Y = 36;
/** What is left between two rows, where the links' counts find room. */
const ROW_GAP = 46;
const PITCH = NODE_H + ROW_GAP;
/** No row is longer than this, however wide the screen: a link stays short enough to follow. */
const COLS_MAX = 4;
/** Up to this many rows of one and two (two and three…) agents; past it every row is full, or a big team would be endless. */
const LOOSE_ROWS = 6;

export interface ZonePlan { height: number; at: Record<string, Spot> }

/** The places of a project for `n` agents, the top row first: rows of `cols` and `cols - 1` by turns, so that links cross few agents. */
function places(n: number, width: number): Spot[][] {
  const cols = Math.min(COLS_MAX, Math.max(1, Math.floor(width / (NODE_W + 6))));
  const row = (k: number, r: number): Spot[] => Array.from({ length: k }, (_, i) => ({
    x: Math.round(k === cols ? (width * (i + 0.5)) / k : (width * (i + 1)) / (k + 1)), y: NODE_H / 2 + r * PITCH
  }));
  if (n <= cols) return [row(n, 0)];
  const loose = cols > 1 && n <= (cols * 2 - 1) * (LOOSE_ROWS / 2);
  const rows: Spot[][] = [];
  for (let left = n; left > 0; ) { const k = loose && rows.length % 2 ? cols - 1 : cols; rows.push(row(k, rows.length)); left -= k; }
  return rows;
}

const clash = (p: Spot, q: Spot): boolean => Math.abs(p.x - q.x) < NODE_W && Math.abs(p.y - q.y) < NODE_H;

/** The agents, each next to those it talks with: from the one with the most links, then theirs. */
function byLinks(ids: readonly string[], links: readonly Link[]): string[] {
  const near = new Map(ids.map(id => [id, new Set<string>()]));
  for (const { a, b } of links) if (a !== b && near.has(a) && near.has(b)) { near.get(a)!.add(b); near.get(b)!.add(a); }
  const rank = new Map(ids.map((id, i) => [id, i]));
  const first = (x: string, y: string) => near.get(y)!.size - near.get(x)!.size || rank.get(x)! - rank.get(y)!;
  const out = new Set<string>();
  for (const start of [...ids].sort(first)) {
    const queue = [start];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (out.has(id)) continue;
      out.add(id);
      queue.push(...[...near.get(id)!].filter(x => !out.has(x)).sort(first));
    }
  }
  return [...out];
}

/**
 * The map of one project, `width` px wide. `prev`: where its agents stood before; they keep their places while these still hold, and a
 * newcomer takes a free one. The agent with the most links stands in the middle of a team, the others around it.
 */
export function planZone(ids: readonly string[], links: readonly Link[], width: number, prev: Readonly<Record<string, Spot>> = {}): ZonePlan {
  const rows = places(ids.length, width);
  const bottom = rows.length * PITCH;
  const at: Record<string, Spot> = {};
  for (const id of ids) {
    const p = prev[id];
    // A place out of a narrower screen, or far below what the team needs now, does not hold.
    if (p && p.x >= NODE_W / 2 && p.x <= width - NODE_W / 2 && p.y < bottom + PITCH && !Object.values(at).some(q => clash(p, q))) at[id] = p;
  }
  const waiting = byLinks(ids, links).filter(id => !at[id]);
  if (waiting.length) {
    const centre = { x: width / 2, y: (bottom - ROW_GAP) / 2 };
    const far = (p: Spot) => Math.hypot(p.x - centre.x, p.y - centre.y);
    const free: Spot[] = [];
    // Rows are added while the ones above are held by agents that stand between two of their places.
    for (let n = ids.length; free.length < waiting.length; n++) {
      free.length = 0;
      for (const p of places(n, width).flat()) if (![...Object.values(at), ...free].some(q => clash(p, q))) free.push(p);
    }
    // The last row may be longer than what is left to place: its first places are taken, kept in the middle of a team of a few.
    const used = free.slice(0, waiting.length).sort((p, q) => far(p) - far(q) || p.y - q.y || p.x - q.x);
    waiting.forEach((id, i) => { at[id] = used[i]!; });
  }
  return { height: Math.max(NODE_H, ...Object.values(at).map(p => p.y + NODE_H / 2)), at };
}
