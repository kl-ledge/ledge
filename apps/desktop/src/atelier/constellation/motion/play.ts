import { pointOn, type Curve } from '../links';
import type { Spot } from '../place';
import type { Change } from './changes';

/**
 * « Étoile », the approved mockup's animations (docs/mockups/atelier-constellation/constellation/app.js: arrive, leave, relay, connect),
 * on the elements the board has drawn. Only transforms, opacities and dash offsets move. Each part, once over or cut short, takes its
 * animations and its own elements away: what remains is what the CSS already says.
 */

const OUT = 'cubic-bezier(.2,.8,.3,1)', IN = 'cubic-bezier(.5,0,.8,.4)', BOTH = 'ease-in-out';
/** Past its end by this much, a part is over even if nobody said so: a window that is not drawn tells no end. */
const GRACE_MS = 500;
/** An arrival's lines start here, each one this much after the one before. */
const WIRES_AT = 620, WIRE_MS = 420, WIRE_STEP = 45;
/** A first contact: the star lights up, then travels. */
const LIGHT_MS = 200, TRAVEL_MS = 720;
/** The travel's curve is read at this many points. */
const STEPS = 24;
const HALO_STAR = 'board-star';

/** How long an arrival lasts, its lines included. */
export const arrivalMs = (lines: number): number => (lines === 0 ? 840 : WIRES_AT + WIRE_MS + (lines - 1) * WIRE_STEP);

export interface PlayContext {
  /** A session's or a seat's element on the board; for a leaving seat, the one it had. */
  agent(id: string): HTMLElement | undefined;
  /** The lines this change draws, or takes back: the board's own paths, which say the seat they start from. */
  lines: readonly SVGPathElement[];
  /** A line's count. */
  count(line: SVGPathElement): HTMLElement | undefined;
  /** Where a seat's circle is on the board, and its zone's colour; for a leaving seat, where it was. */
  stood(seat: string): { at: Spot; color: string } | undefined;
  /** Layers for what is drawn apart: under the lines, and over the agents. */
  under: HTMLElement; over: HTMLElement;
  /** Before it starts, in ms. */
  delay: number;
  zoom: number;
  /** « Relève », over an agent that takes another one's place. */
  relay: string | null;
}

export interface Playing {
  done: Promise<void>;
  /** Its lines are drawn to their end; settled at the latest with `done`. */
  drawn: Promise<void>;
  cancel(): void;
  /** The board was drawn again: its lines may have moved. */
  follow(): void;
}

interface Move { animation: Animation; end: number }
function move(el: Element, frames: Keyframe[], ms: number, delay = 0, easing = OUT): Move {
  return { animation: el.animate(frames, { duration: ms, delay, easing, fill: 'both' }), end: delay + ms };
}

/** The parts of one change. */
class Reel {
  private readonly parts = new Set<(cut: boolean) => void>();
  private settle = () => {};
  private settleDrawn = () => {};
  readonly done = new Promise<void>(resolve => { this.settle = resolve; });
  readonly drawn = new Promise<void>(resolve => { this.settleDrawn = resolve; });
  readonly followers: (() => void)[] = [];

  /** Moves that end together, and what they are drawn with. `then` comes only if nothing cut them short. */
  part(moves: readonly Move[], props: readonly Element[], then?: () => void): void {
    let left = moves.length;
    const end = (cut: boolean) => {
      if (!this.parts.delete(end)) return;
      clearTimeout(timer);
      for (const { animation } of moves) { animation.onfinish = null; animation.cancel(); }
      for (const prop of props) prop.remove();
      if (!cut) then?.();
      this.check();
    };
    this.parts.add(end);
    const timer = setTimeout(() => end(false), Math.max(...moves.map(m => m.end)) + GRACE_MS);
    for (const { animation } of moves) animation.onfinish = () => { if (--left === 0) end(false); };
  }
  linesDrawn(): void { this.settleDrawn(); }
  check(): void { if (this.parts.size === 0) { this.settleDrawn(); this.settle(); } }
  play(): Playing {
    this.check();
    return { done: this.done, drawn: this.drawn, cancel: () => { for (const end of [...this.parts]) end(true); }, follow: () => { for (const follow of this.followers) follow(); } };
  }
}

const element = (page: Document, className: string): HTMLElement => { const el = page.createElement('div'); el.className = className; el.setAttribute('aria-hidden', 'true'); return el; };
const drawing = (page: Document, name: string, attributes: Record<string, string>): SVGElement => {
  const el = page.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  return el;
};

/** An agent's own parts. Null without its circle. */
function partsOf(agent: HTMLElement | undefined) {
  const ring = agent?.querySelector<HTMLElement>('.board-ring'), face = ring?.firstElementChild, label = agent?.querySelector('.board-label');
  return agent && ring && face && label ? { agent, ring, face, label, moons: [...agent.querySelectorAll('.board-moon')], r: parseFloat(ring.style.width) / 2 } : null;
}

/** A circle to trace round an agent and a star at its centre: inside its element, they go where it goes. */
function halo(agent: HTMLElement, r: number, tone?: 'ink' | 'line' | 'task') {
  const page = agent.ownerDocument, el = element(page, tone ? `board-halo ${tone}` : 'board-halo');
  el.style.top = `${r}px`;
  const svg = drawing(page, 'svg', { width: '1', height: '1' }), circle = drawing(page, 'circle', { r: String(r - 1.2), pathLength: '1', transform: 'rotate(-90)' });
  const star = page.createElement('i');
  star.className = HALO_STAR;
  svg.append(circle);
  el.append(svg, star);
  agent.append(el);
  return { el, circle, star };
}

/** « Relève » over an agent, for 2.2 s: in the layer over the counts, which would cover it. */
function tell(reel: Reel, seat: string, r: number, ctx: PlayContext, delay: number): void {
  if (ctx.relay === null) return;
  const tag = element(ctx.over.ownerDocument, 'board-relay');
  tag.textContent = ctx.relay;
  const follow = () => { const at = ctx.stood(seat)?.at; if (at) Object.assign(tag.style, { left: `${at.x}px`, top: `${at.y - r - 30}px` }); };
  follow();
  reel.followers.push(follow);
  ctx.over.append(tag);
  reel.part([move(tag, [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 2200, delay, 'linear')], [tag]);
}

/** Copies of these lines, each to be drawn from `seat`'s end or taken back from it, for `followers` to keep on theirs. */
function wires(reel: Reel, ctx: PlayContext, tone: string) {
  const page = ctx.under.ownerDocument, svg = drawing(page, 'svg', { class: `board-wires ${tone}`, width: '1', height: '1' });
  const copies = ctx.lines.map(line => ({ line, copy: drawing(page, 'path', { pathLength: '1' }) as SVGPathElement }));
  const follow = () => { for (const { line, copy } of copies) copy.setAttribute('d', line.getAttribute('d') ?? ''); };
  follow();
  reel.followers.push(follow);
  svg.append(...copies.map(c => c.copy));
  ctx.under.append(svg);
  return { svg, copies };
}
/** The dash offset that hides a whole line, so that it comes from `seat`'s end; the opposite takes it back from there. */
const hiddenFrom = (line: SVGPathElement, seat: string): number => (line.dataset.from === seat ? 1 : -1);
/** Out of sight while a copy is drawn in its place. */
const hide = (el: Element, until: number): Move => move(el, [{ opacity: 0 }, { opacity: 0 }], until);

function arrive(reel: Reel, seat: string, ctx: PlayContext): void {
  const it = partsOf(ctx.agent(seat)), wait = ctx.delay;
  if (!it) return;
  const { el, circle, star } = halo(it.agent, it.r);
  // An idle agent's logo is dimmed: it comes to that, and not to more.
  const full = getComputedStyle(it.face).opacity || '1';
  reel.part([
    move(star, [{ transform: 'scale(0) rotate(-45deg)', opacity: 0 }, { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.4 }, { transform: 'scale(.2) rotate(30deg)', opacity: 0 }], 620, wait),
    move(circle, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 480, wait + 180),
    move(it.ring, [{ opacity: 0 }, { opacity: 1 }], 220, wait + 520),
    move(it.face, [{ transform: 'scale(.2) rotate(-60deg)', opacity: 0 }, { transform: 'scale(1.12) rotate(4deg)', opacity: full, offset: 0.7 }, { transform: 'none', opacity: full }], 520, wait + 300),
    move(it.label, [{ translate: '0 8px', opacity: 0 }, { translate: '0 0', opacity: 1 }], 280, wait + 560),
    ...it.moons.map(moon => move(moon, [{ opacity: 0 }, { opacity: 1 }], 280, wait + 560))
  ], [el]);
  tell(reel, seat, it.r, ctx, wait + 450);
  if (ctx.lines.length === 0) { reel.linesDrawn(); return; }
  const { svg, copies } = wires(reel, ctx, 'new'), end = wait + arrivalMs(copies.length);
  reel.part(copies.flatMap(({ line, copy }, i) => {
    const count = ctx.count(line);
    return [move(copy, [{ strokeDashoffset: hiddenFrom(line, seat) }, { strokeDashoffset: 0 }], WIRE_MS, wait + WIRES_AT + i * WIRE_STEP), hide(line, end), ...(count ? [hide(count, end)] : [])];
  }), [svg], () => reel.linesDrawn());
}

/** The agent is no longer on the board: a copy of it, where it was, that nothing can reach. */
function copyOf(gone: HTMLElement, { at, color }: { at: Spot; color: string }, r: number): HTMLElement {
  const copy = gone.cloneNode(true) as HTMLElement;
  for (const prop of copy.querySelectorAll('.board-halo, .board-pulse')) prop.remove();
  for (const el of [copy, ...copy.querySelectorAll('*')]) for (const name of ['data-agent', 'data-seat', 'title']) el.removeAttribute(name);
  copy.classList.remove('sel', 'dim', 'carried');
  copy.classList.add('board-gone');
  copy.setAttribute('aria-hidden', 'true');
  copy.setAttribute('inert', '');
  copy.style.left = `${at.x}px`;
  copy.style.top = `${at.y - r}px`;
  copy.style.setProperty('--c', color);
  return copy;
}

function leave(reel: Reel, seat: string, ctx: PlayContext): void {
  const was = partsOf(ctx.agent(seat)), stood = ctx.stood(seat), wait = ctx.delay;
  if (!was || !stood) return;
  const copy = copyOf(was.agent, stood, was.r), it = partsOf(copy)!;
  ctx.over.append(copy);
  // The circle fades before the logo has gone: each has its own.
  const face = it.ring.cloneNode(true) as HTMLElement;
  face.classList.add('board-face');
  (it.face as HTMLElement).style.visibility = 'hidden';
  const { el, circle, star } = halo(copy, it.r, 'ink');
  el.before(face);
  const back = ctx.lines.length > 0 ? wires(reel, ctx, 'new') : null;
  reel.part([
    move(it.label, [{ opacity: 1 }, { opacity: 0 }], 180, wait),
    ...it.moons.map(moon => move(moon, [{ opacity: 1 }, { opacity: 0 }], 180, wait)),
    move(it.ring, [{ opacity: 1 }, { opacity: 0 }], 160, wait + 100),
    move(circle, [{ strokeDashoffset: 0, opacity: 0.7 }, { strokeDashoffset: -1, opacity: 0.7 }], 420, wait + 100, IN),
    move(face, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.12) rotate(50deg)', opacity: 0 }], 420, wait + 140, IN),
    move(star, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(.75)', opacity: 1, offset: 0.45 }, { transform: 'translateY(-46px) scale(.1) rotate(60deg)', opacity: 0 }], 760, wait + 330),
    ...(back?.copies ?? []).map(({ line, copy: wire }, i) => move(wire, [{ strokeDashoffset: 0, opacity: 0.8 }, { strokeDashoffset: -hiddenFrom(line, seat), opacity: 0.8 }], 320, wait + i * WIRE_STEP, IN))
  ], back ? [copy, back.svg] : [copy]);
}

function relay(reel: Reel, seat: string, ctx: PlayContext): void {
  const it = partsOf(ctx.agent(seat)), wait = ctx.delay;
  if (!it) return;
  const { el, circle, star } = halo(it.agent, it.r, 'ink');
  star.remove();
  reel.part([
    move(circle, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0, offset: 0.6 }, { strokeDashoffset: -1 }], 900, wait, BOTH),
    move(it.face, [{ transform: 'none' }, { transform: 'rotateY(90deg)', offset: 0.45 }, { transform: 'rotateY(270deg)', offset: 0.55 }, { transform: 'rotateY(360deg)' }], 800, wait, BOTH)
  ], [el]);
  tell(reel, seat, it.r, ctx, wait);
}

/** A drawn line's curve, read from its path. */
function curveIn(line: SVGPathElement): Curve {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (line.getAttribute('d')?.match(/-?[\d.]+/g) ?? []).map(Number);
  return { from: { x: x0, y: y0 }, mid: { x: x1, y: y1 }, to: { x: x2, y: y2 } };
}

/** The star's way along a line and the line behind it, from `start`'s end: the same moments for both, so that one draws the other. */
function travel(line: SVGPathElement, start: string): { star: Keyframe[]; wire: Keyframe[] } {
  const curve = curveIn(line), forth = line.dataset.from === start;
  const spots = Array.from({ length: STEPS + 1 }, (_, i) => {
    const k = i / STEPS, t = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
    return { k, t, ...pointOn(curve, forth ? t : 1 - t) };
  });
  let length = 0;
  const run = spots.map((p, i) => (length += i === 0 ? 0 : Math.hypot(p.x - spots[i - 1]!.x, p.y - spots[i - 1]!.y)));
  return {
    star: spots.map(({ k, x, y }) => ({ offset: k, transform: `translate(${x}px, ${y}px)` })),
    wire: run.map((done, i) => ({ offset: i / STEPS, strokeDashoffset: (forth ? 1 : -1) * (1 - done / (length || 1)) }))
  };
}

/** The one who speaks: its circle swells, or its mascot jumps. */
function pulse(reel: Reel, agent: HTMLElement | undefined, delay: number): void {
  const it = partsOf(agent);
  if (!it) return;
  if (it.face.matches('.board-pet')) { reel.part([move(it.face, [{ translate: '0 0' }, { translate: '0 -14px', offset: 0.4 }, { translate: '0 0' }], 600, delay, 'ease')], []); return; }
  const el = element(it.agent.ownerDocument, 'board-pulse'), size = it.r + 9;
  Object.assign(el.style, { width: `${size * 2}px`, height: `${size * 2}px`, top: '-9px', marginLeft: `${-size}px` });
  it.agent.append(el);
  const rest = `scale(${it.r / size})`;
  reel.part([move(el, [{ transform: rest }, { transform: 'scale(1)', offset: 0.3 }, { transform: rest }], 900, delay, 'ease')], [el]);
}

function connect(reel: Reel, { from, to }: { from: string; to: string }, ctx: PlayContext): void {
  const [line] = ctx.lines, start = ctx.agent(from)?.dataset.seat, wait = ctx.delay;
  if (!line || start === undefined) return;
  const tone = line.classList.contains('task') ? 'task' : 'line', count = ctx.count(line);
  const { svg, copies } = wires(reel, ctx, tone);
  const star = element(ctx.over.ownerDocument, `board-traveller ${tone}`), light = star.ownerDocument.createElement('i');
  light.className = HALO_STAR;
  star.append(light);
  ctx.over.append(star);
  const way = travel(line, start), end = wait + LIGHT_MS + TRAVEL_MS;
  const going = move(star, way.star, TRAVEL_MS, wait + LIGHT_MS, 'linear'), drawn = move(copies[0]!.copy, way.wire, TRAVEL_MS, wait + LIGHT_MS, 'linear');
  let d = line.getAttribute('d');
  reel.followers.push(() => {
    if (line.getAttribute('d') === d) return;
    d = line.getAttribute('d');
    const next = travel(line, start);
    (going.animation.effect as KeyframeEffect | null)?.setKeyframes(next.star);
    (drawn.animation.effect as KeyframeEffect | null)?.setKeyframes(next.wire);
  });
  // From afar it stays as big as a name does.
  const size = 0.75 * Math.max(1, 0.8 / ctx.zoom);
  pulse(reel, ctx.agent(from), wait);
  reel.part([
    going, drawn,
    move(light, [{ scale: '0' }, { scale: String(size) }], LIGHT_MS, wait, 'linear'),
    move(light, [{ rotate: '0deg' }, { rotate: '180deg' }], TRAVEL_MS, wait + LIGHT_MS, BOTH),
    hide(line, end), ...(count ? [hide(count, end)] : [])
  ], [svg, star], () => {
    reel.linesDrawn();
    // One that is only there for the Tab key stays unseen.
    if (count && !count.matches('.unseen')) {
      const at = (k: number) => `translate(-50%, -50%) scale(calc(var(--k) * ${k}))`;
      reel.part([move(count, [{ transform: at(0.2), opacity: 0 }, { transform: at(1.18), opacity: 1, offset: 0.6 }, { transform: at(1), opacity: 1 }], 360)], []);
    }
    const other = partsOf(ctx.agent(to));
    if (!other) return;
    const landing = halo(other.agent, other.r, tone);
    reel.part([
      move(landing.circle, [{ strokeDashoffset: 1, opacity: 1 }, { strokeDashoffset: 0, opacity: 1, offset: 0.6 }, { strokeDashoffset: 0, opacity: 0 }], 620),
      move(landing.star, [{ transform: 'scale(.75)', opacity: 0.9 }, { transform: 'scale(1.25) rotate(40deg)', opacity: 0 }], 420)
    ], [landing.el]);
  });
}

/** Plays one change. Without `Element.animate`, it is over at once. */
export function playChange(change: Change, ctx: PlayContext): Playing {
  const reel = new Reel();
  if (typeof Element.prototype.animate === 'function') {
    if (change.kind === 'connect') connect(reel, change, ctx);
    else ({ arrive, leave, relay })[change.kind](reel, change.seat, ctx);
  }
  return reel.play();
}
