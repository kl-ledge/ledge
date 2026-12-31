import type { Session, ThreadItem } from '@ledge/protocol';

/* The commands tray's mockup: the daemon, simulated in the page (a WebSocket that answers what Desktop asks; nothing leaves the
   page), in the shapes of apps/desktop/e2e/daemon.ts. One session, Otto (Claude Code), in the scene the address names. All names
   and texts are made up. */

const q = new URLSearchParams(location.search);
const fr = q.get('lang') !== 'en';
const scene = q.get('scene') ?? 'work';
const T0 = Date.now();
const at = (s: number) => new Date(T0 + s * 1000).toISOString();

const watch = { id: 'toolu_watch', label: fr ? 'Surveiller les PR et la branche front, s’arrêter au premier changement' : 'Watch the PRs and the front branch, stop at the first change', since: at(-38 * 60) };
const e2e = { id: 'toolu_e2e', label: fr ? 'Lancer la suite e2e du lot 13' : 'Run the e2e suite of lot 13', since: at(-6 * 60 - 20) };

const background = scene === 'idle' || scene === 'folded' ? [watch, e2e] : [watch];
const helpers = scene === 'both'
  ? [{ id: 'h1', kind: 'Explore', task: fr ? 'Chercher les appels de setTimeout' : 'Find the setTimeout calls', state: 'working' }]
  : [];
const working = scene === 'work';

const otto = {
  id: 'otto', name: 'Otto', tool: 'claude', cwd: '/home/sam/atlas', project: 'atlas', title: 'otto', tmuxSession: 'ledge-otto',
  branch: 'main', topic: fr ? 'Suivre les PR de la release' : 'Follow the release PRs',
  state: working || scene === 'both' ? 'working' : 'idle', helpers, background,
  ...(working ? { running: [{ id: 'toolu_fg', tool: 'Bash', label: fr ? 'Voir ce qui a changé depuis le dernier passage' : 'See what changed since the last check', since: at(-14) }] } : {}),
  startedAt: at(-5400), lastActivityAt: at(-5), source: 'launcher'
} as unknown as Session;

const items: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: at(-40 * 60), turn: 1, text: fr ? 'Surveille les PR de la release et préviens-moi au premier changement.' : 'Watch the release PRs and tell me at the first change.' },
  { kind: 'tool', id: 'toolu_watch', at: at(-38 * 60 - 2), turn: 1, tool: 'Bash', label: `Bash · ${watch.label}`, status: 'success', files: [], durationMs: 400 },
  { kind: 'reply', id: 'r1', at: at(-38 * 60), turn: 1, text: fr ? 'C’est lancé : la surveillance tourne en arrière-plan et me réveille au premier changement.' : 'Started: the watch runs in the background and wakes me at the first change.' },
  { kind: 'prompt', id: 'p2', at: at(-20), turn: 2, text: fr ? 'la surveillance est toujours active ?' : 'is the watch still running?' },
  ...(working
    ? [{ kind: 'tool', id: 'toolu_fg', at: at(-14), turn: 2, tool: 'Bash', label: `Bash · ${fr ? 'Voir ce qui a changé depuis le dernier passage' : 'See what changed since the last check'}`, status: 'running', files: [] }]
    : [{ kind: 'tool', id: 'toolu_fg', at: at(-14), turn: 2, tool: 'Bash', label: `Bash · ${fr ? 'Voir ce qui a changé depuis le dernier passage' : 'See what changed since the last check'}`, status: 'success', files: [], durationMs: 3200 },
       { kind: 'reply', id: 'r2', at: at(-8), turn: 2, text: fr ? 'Oui, elle tourne toujours, et rien n’a changé depuis son lancement.' : 'Yes, it is still running, and nothing has changed since it started.' }])
] as ThreadItem[];

const daemon = { version: '0.95.0', install: 'npm', systemd: true, routing: true, aside: true, ping: true };
const projects = { projects: [{ id: 'atlas', name: 'atlas', color: 'blue', description: '', repos: [{ machine: 'local', path: '/home/sam/atlas' }] }], rules: [] };

type Msg = Record<string, any>;
class FakeSocket {
  readyState = 0;
  onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    const local = /127\.0\.0\.1:47831\/?$/.test(url);
    setTimeout(() => {
      if (!local) { this.readyState = 3; this.onclose?.(); return; }
      this.readyState = 1; this.onopen?.();
      this.push({ type: 'snapshot', sessions: [otto], launcher: [], daemon });
      this.push({ type: 'machines', machines: [{ id: 'local', label: 'WSL' }] }); this.push({ type: 'projects', projects });
      this.push({ type: 'island', prefs: null });
    }, 0);
  }
  push(m: Msg) { queueMicrotask(() => { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(m) }); }); }
  send(data: string) {
    let m: Msg; try { m = JSON.parse(data); } catch { return; }
    if (m.type === 'ping') this.push({ type: 'pong', requestId: m.requestId });
    if (m.type === 'session.thread' && m.id === 'otto') this.push({ type: 'session.thread', id: m.id, items });
    if (m.type === 'models.list') this.push({ type: 'models.listing', requestId: m.requestId, tool: m.tool, models: [] });
    if (m.type === 'session.commands') this.push({ type: 'session.commands.listing', requestId: m.requestId, id: m.id, tool: 'claude', commands: [] });
    if (m.type === 'openrig.status') this.push({ type: 'openrig.state', requestId: m.requestId, state: { installed: false, daemon: { state: 'stopped' }, kernel: { state: 'stopped' }, rigs: [], at: at(0) } });
  }
  close() { this.readyState = 3; }
}
(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
