import type { Session, ThreadItem } from '@ledge/protocol';

/* Windows without WSL, lot 4's mockup: the daemons, simulated in the page (a WebSocket that answers what Desktop asks; nothing
   leaves the page), in the shapes of apps/desktop/e2e/daemon.ts. This PC's daemon runs natively (Windows paths, Claude Code and
   Codex only); the EC2 machine is a Linux Ledge with OpenRig, reached over SSH. All names, paths and texts are made up.
   `agents=` in the address sets what this PC has: `both` (default), `codex-missing`, `none`. */

const q = new URLSearchParams(location.search);
const fr = q.get('lang') !== 'en';
const T0 = Date.now();
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const HOME = 'C:\\Users\\sam';

const session = (id: string, extra: Partial<Session>): Session =>
  ({ id, name: id, tool: 'claude', cwd: `${HOME}\\work\\atlas`, project: 'atlas', title: id, tmuxSession: `ledge-${id}`, state: 'idle', helpers: [], startedAt: at(-5400), lastActivityAt: at(-90), source: 'launcher', ...extra }) as Session;

const local: Session[] = [
  session('rex', { name: 'Rex', branch: 'feat/export', topic: fr ? 'Export des factures en CSV' : 'Export invoices as CSV', state: 'working' }),
  session('ivo', { name: 'Ivo', tool: 'codex', cwd: `${HOME}\\work\\portail`, project: 'portail', topic: fr ? 'Relire la page de connexion' : 'Review the sign-in page', state: 'waiting_input' })
];
const remote: Session[] = [
  session('dev-build', { name: 'dev-build', cwd: '/home/ubuntu/atlas', project: 'atlas', branch: 'feat/api', rig: { name: 'atlas-dev', seat: 'dev-build@atlas-dev', role: 'dev' }, topic: fr ? 'API des factures' : 'Invoices API', state: 'working' }),
  session('review', { name: 'review', tool: 'codex', cwd: '/home/ubuntu/atlas', project: 'atlas', rig: { name: 'atlas-dev', seat: 'review@atlas-dev', role: 'review' }, state: 'idle' })
];
const threads: Record<string, ThreadItem[]> = {
  rex: [
    { kind: 'prompt', id: 'p1', at: at(-600), turn: 1, text: fr ? 'Ajoute un export CSV des factures, avec un test.' : 'Add a CSV export of the invoices, with a test.' },
    { kind: 'tool', id: 't1', at: at(-590), turn: 1, tool: 'Read', label: `${HOME}\\work\\atlas\\src\\invoices.ts`, status: 'success', files: [], durationMs: 200 },
    { kind: 'tool', id: 't2', at: at(-560), turn: 1, tool: 'Edit', label: `${HOME}\\work\\atlas\\src\\export.ts`, status: 'success', files: [], durationMs: 300 },
    { kind: 'tool', id: 't3', at: at(-500), turn: 1, tool: 'Bash', label: 'npm test -- export', status: 'running', files: [] }
  ] as ThreadItem[]
};

const agents = q.get('agents') ?? 'both';
/** What `agents.status` would answer (lot 4's Agents card). */
/** `agents=codex-npm`: Codex only as npm's `codex.cmd` shim, which the daemon never runs (no shell): `agents.status` says so (`shim: 'npm'`). */
(window as unknown as { __mockNpm: boolean }).__mockNpm = agents === 'codex-npm';
(window as unknown as { __mockAgents: unknown }).__mockAgents = {
  claude: agents === 'none' ? null : { version: '2.4.1', path: `${HOME}\\.local\\bin\\claude.exe` },
  codex: agents === 'both' ? { version: '0.166.0', path: `${HOME}\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe` } : null
};

const daemon = { version: '0.83.0', install: 'npm', systemd: false, routing: true, aside: true, ping: true };
const snapshot = () => ({ type: 'snapshot', sessions: local, launcher: [], daemon });
const machines = [{ id: 'local', label: fr ? 'Ce PC' : 'This PC' }, { id: 'ec2', label: 'EC2', ssh: 'ec2-equipe' }];
const projects = { projects: [
  { id: 'atlas', name: 'atlas', color: 'blue', description: '', repos: [{ machine: 'local', path: `${HOME}\\work\\atlas` }, { machine: 'ec2', path: '/home/ubuntu/atlas' }] },
  { id: 'portail', name: 'portail', color: 'green', description: '', repos: [{ machine: 'local', path: `${HOME}\\work\\portail` }] }
], rules: [] };

/** The EC2 machine's OpenRig: one rig with two seats. This PC has no OpenRig. */
const seat = (logicalId: string, runtime: string, activity: string) => ({ logicalId, session: `${logicalId.replace('.', '-')}@atlas-dev`, runtime, model: null, sessionStatus: 'running', lifecycleState: 'running', activity, stopped: false, work: 0 });
const RIG_STATE = { installed: true, version: '0.8.1', daemon: { state: 'running', pid: 4120, port: 7433 }, kernel: { state: 'ready' }, at: at(0),
  rigs: [{ id: 'a', name: 'atlas-dev', status: 'running', lifecycleState: 'running', seats: 2, running: 2, attention: 0, uptime: '2d', snapshot: null,
    nodes: [seat('dev.build', 'claude-code', 'working'), seat('review', 'codex', 'idle')] }] };
const NO_RIG = { installed: false, daemon: { state: 'stopped' }, kernel: { state: 'stopped' }, rigs: [], at: at(0) };

type Msg = Record<string, any>;
let dropped = false;
class FakeSocket {
  readyState = 0;
  onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  readonly remote: boolean;
  constructor(readonly url: string) {
    const isLocal = /127\.0\.0\.1:47831\/?$/.test(url);
    this.remote = /127\.0\.0\.1:47831\/ssh\/ec2-equipe$/.test(url);
    // `daemon=down` in the address: this PC's daemon never answers (the supervisor's states).
    const down = q.get('daemon') === 'starting' || q.get('daemon') === 'noruntime' || (q.get('daemon') === 'down' && dropped);
    setTimeout(() => {
      if ((!isLocal && !this.remote) || (isLocal && down)) { this.readyState = 3; this.onclose?.(); return; }
      this.readyState = 1; this.onopen?.();
      if (this.remote) { this.push({ type: 'snapshot', sshAlias: 'ec2-equipe', sessions: remote, daemon: { ...daemon, systemd: true, openrig: true } }); return; }
      this.push(snapshot()); this.push({ type: 'machines', machines });
      // `daemon=down`: this PC's daemon stops a moment after the page opened, and does not come back.
      if (q.get('daemon') === 'down') setTimeout(() => { dropped = true; this.readyState = 3; this.onclose?.(); }, 900); this.push({ type: 'projects', projects });
      this.push({ type: 'island', prefs: null });
    }, 0);
  }
  push(m: Msg) { queueMicrotask(() => { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(m) }); }); }
  send(data: string) {
    let m: Msg; try { m = JSON.parse(data); } catch { return; }
    if (m.type === 'openrig.status') this.push({ type: 'openrig.state', requestId: m.requestId, state: this.remote ? RIG_STATE : NO_RIG });
    if (m.type === 'ping') this.push({ type: 'pong', requestId: m.requestId });
    if (m.type === 'session.thread' && threads[m.id]) this.push({ type: 'session.thread', id: m.id, items: threads[m.id] });
    if (m.type === 'term.watch') this.push({ type: 'term.opened', id: m.id, cols: m.cols, rows: m.rows, screen: `PS ${HOME}\\work\\atlas> `, cursor: { x: 26, y: 0 } });
    if (m.type === 'models.list') this.push({ type: 'models.listing', requestId: m.requestId, tool: m.tool, models: [] });
    if (m.type === 'session.commands') this.push({ type: 'session.commands.listing', requestId: m.requestId, id: m.id, tool: 'claude', commands: [] });
    if (m.type === 'repos.info') this.push({ type: 'repos.info', requestId: m.requestId, repos: m.paths.map((path: string) => ({ path, exists: true, branch: 'main' })) });
    if (m.type === 'chat.history') this.push({ type: 'chat.history', turns: [] });
  }
  close() { this.readyState = 3; }
}
(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
const w = window as unknown as Record<string, unknown>;
// A PC without WSL: the new terminal menu finds PowerShell, cmd and the bundled Git Bash.
w.__ledgeShells = { wsl: null, powershell: true, cmd: true, gitBash: true };
// Desktop's own local shells (Tauri's pty in the app): here a stand-in that shows a PowerShell prompt in the session's folder.
const enc = new TextEncoder();
w.__ledgeFakePty = {
  open: async (_argv: string[], _size: unknown, on: { data(b: Uint8Array): void }) => {
    queueMicrotask(() => on.data(enc.encode(`Windows PowerShell\r\n\r\nPS ${HOME}\\work\\atlas> `)));
    return { write: (d: string) => on.data(enc.encode(d)), resize: () => {}, close: () => {} };
  }
};
