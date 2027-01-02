import { useMemo, type CSSProperties } from 'react';
import type { PhonePairLink, PhoneSession } from '@ledge/protocol';
import type { HomeRow } from '../agents/groups';
import { stateOf } from '../agents/standing';
import { copy } from '../copy';
import { ageLabel } from '../model/requests';
import { activeHelpers } from '../model/sessions';
import { href, type Route } from '../router';
import { useLongPress } from '../screens/longPress';
import { AgentAvatar } from '../ui/AgentAvatar';
import { Icon } from '../ui/icons';
import { useWide } from '../ui/layout';
import { Dot } from '../ui/kit/marks';
import { NameCut, twoLines } from '../ui/NameCut';
import { chipWidth, planLines, type Line } from './lines';
import type { MapZone } from './map';
import { NODE_W, planZone, type Spot } from './place';

/** Where the agents of each project stood, and its links, for each width it was drawn at: the map is the same after a chat, a newcomer
 *  moves nobody, and a count that grows leaves the others alone. */
const places = new Map<string, { who: string; at: Record<string, Spot>; lines: Line[] }>();
export const forgetPlaces = (): void => places.clear();

/** Where an agent's chat opens from the map: beside it on a tablet, over it on a phone. */
export const chatRoute = (sessionId: string, wide: boolean): Route => (wide ? { name: 'atelier', sessionId } : { name: 'thread', sessionId });

/** An agent on the map: its round, its name, and how it stands; the whole of it leads to its chat. */
function Node({ row, spot, unit, now: clock, offline, selected, closing, onPress }: {
  row: HomeRow; spot: Spot; unit: number; now: number; offline: boolean; selected: boolean; closing: boolean; onPress: (s: PhoneSession) => void;
}) {
  const { session: s, view } = row, { standing, tone, doing, script } = view;
  const press = useLongPress(() => onPress(s)), wide = useWide();
  const kids = activeHelpers(s), lines = twoLines(s.name), state = stateOf(view);
  const age = clock - Date.parse(view.since) < 60_000 ? copy.home.now : ageLabel(view.since, clock);
  const now = closing ? copy.sessions.closing : script ? copy.home.scripts.map(age) : standing === 'working' && doing ? doing.detail || doing.verb : state;
  // What it waits for, or does, is read after its state; a free agent's last words are not.
  const more = closing ? copy.sessions.closing : standing === 'waiting' ? view.text : script ? `${age}, ${script.label}` : standing === 'working' && doing ? [doing.verb, doing.detail].filter(Boolean).join(' ') : '';
  return (
    <li className="map-node" style={{ left: spot.x * unit, top: spot.y * unit }}>
      <a href={href(chatRoute(s.id, wide))} data-agent={s.id} data-standing={standing} data-tone={tone} aria-current={selected ? 'true' : undefined}
        aria-label={[s.name, state, more, kids > 0 ? copy.sessions.kidsLabel(kids) : ''].filter(Boolean).join(', ')} {...press}>
        <AgentAvatar tool={s.tool} standing={standing} tone={tone} size={68 * unit} frozen={offline} />
        <span className="map-name" data-lines={lines ? 2 : 1}>
          {/* A long name takes two lines; its end, which tells two agents of one role apart, is never what is cut. */}
          {lines && <b data-line="">{lines[0]}</b>}
          <span><b data-line=""><NameCut name={lines?.[1] ?? s.name} /></b>{kids > 0 && <small>{copy.sessions.kids(kids)}</small>}</span>
        </span>
        {standing === 'waiting' && !closing ? <span className="map-badge">{state}</span> : <span className="map-state">{now}</span>}
      </a>
    </li>
  );
}

/** What a link counts: its messages today, then its open tasks in blue. */
export function Counts({ link }: { link: Pick<PhonePairLink, 'n' | 'open'> }) {
  return (
    <>
      <span className="map-count"><Icon name="mail" className="size-4" stroke={1.8} />{link.n}</span>
      {link.open > 0 && <span className="map-count text-info"><Icon name="tasks" className="size-4" stroke={1.8} />{link.open}</span>}
    </>
  );
}

/** A project: its name, how many of its agents work, then its agents and the links between them. */
export function Zone({ zone: { group: g, ids, links }, width, now, offline, selected, closing, onPress, onLink, unit = 1 }: {
  zone: MapZone; width: number; /** How many pixels the map's unit takes: more than one with larger text. */ unit?: number; now: number; offline: boolean; selected: string | null; closing: ReadonlySet<string>; onPress: (s: PhoneSession) => void; onLink: (l: PhonePairLink) => void;
}) {
  const title = g.kind === 'rig' ? copy.sessions.rigGroup(g.name) : g.name || copy.pairs.unassigned;
  const key = `${g.id}@${width}`, who = ids.join('\n'), what = links.map(l => `${l.a} ${l.b} ${chipWidth(l)}`).join('\n');
  // These three say all that the places depend on: one more message moves nothing, and costs no new drawing.
  const { plan, lines, height } = useMemo(() => {
    const had = places.get(key), plan = planZone(ids, links, width, had?.at), drawn = planLines(plan, links, width, had?.who === who ? had.lines : []);
    places.set(key, { who, at: plan.at, lines: drawn.lines });
    return { plan, ...drawn };
  }, [key, who, what]);
  const working = g.rows.filter(r => r.view.standing === 'working').length;
  const names = new Map(g.rows.map(r => [r.session.id, r.session.name]));
  return (
    <section aria-label={title} className="map-zone" style={g.color ? { '--c': g.color } as CSSProperties : undefined}>
      <h2>
        {g.kind === 'rig' ? <Dot state="rig" /> : <i aria-hidden="true" />}
        <b>{title}</b>
        <small>{working ? copy.pairs.working(working) : copy.pairs.calm}</small>
      </h2>
      <div className="map-field" style={{ height: height * unit }}>
        <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} style={{ width: width * unit, height: height * unit }}>{lines.map(l => <path key={`${l.a} ${l.b}`} d={`M${l.from.x} ${l.from.y}Q${l.mid.x} ${l.mid.y} ${l.to.x} ${l.to.y}`} />)}</svg>
        <ul aria-label={copy.pairs.agents(title)}>
          {g.rows.map(row => (
            <Node key={row.session.id} row={row} spot={plan.at[row.session.id]!} unit={unit} now={now} offline={offline} selected={selected === row.session.id} closing={closing.has(row.session.id)} onPress={onPress} />
          ))}
        </ul>
        {lines.length > 0 && (
          <ul aria-label={copy.pairs.links(title)}>
            {lines.map(line => links.find(x => x.a === line.a && x.b === line.b)).map((l, i) => l && (
              <li key={`${l.a} ${l.b}`}>
                <button type="button" className="map-chip" style={{ left: lines[i]!.chip.x * unit, top: lines[i]!.chip.y * unit }} data-pair={`${l.a}|${l.b}`}
                  aria-label={copy.pairs.link(names.get(l.a)!, names.get(l.b)!, l.n, l.open)} onClick={() => onLink(l)}>
                  <span><Counts link={l} /></span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** The narrowest a project is drawn beside another. */
const ZONE_MIN = 440;
export const ZONE_GAP = 16, BOARD_PAD = 12;
/** How much larger than usual the person's text is: the map grows with it, never under its usual size. */
export const textScale = (): number => Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1);
/** How many projects stand side by side on a board `width` px wide; the room of each inside its border, in the map's unit, and that
 *  unit in pixels. An agent always fits across a project, so text larger than that grows the map no more. */
export function columnsOf(width: number, zones: number, scale = 1): { columns: number; inner: number; unit: number } {
  const room = width - 2 * BOARD_PAD, columns = Math.max(1, Math.min(zones, Math.floor((room + ZONE_GAP) / (ZONE_MIN * scale + ZONE_GAP))));
  const px = Math.max(NODE_W, Math.floor((room - (columns - 1) * ZONE_GAP) / columns) - 2), unit = Math.min(scale, px / NODE_W);
  return { columns, inner: Math.floor(px / unit), unit };
}
