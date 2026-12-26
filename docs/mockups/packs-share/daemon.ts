import type { PackEntry, PackManifest, Session } from '@ledge/protocol';
import { PACK } from 'virtual:mock-pack';

/* The packs mockup's daemon, simulated in the page (a WebSocket that answers what Desktop asks; nothing leaves the page), in the shapes of
   apps/desktop/e2e/daemon.ts. Its `~/.ledge/packs` holds what the scenario says; the mockup's pack row installs and removes in it
   (`window.__mockPacks`). Lapins & cochons d'Inde is a real pack (build.mjs); Océan is the approved packs mockup's neutral pack, by its
   colours alone here. All names are made up. */

const q = new URLSearchParams(location.search);
export const SCENARIO = q.get('s') ?? 'row';
const T0 = new Date(Date.now() - 5 * 60_000).toISOString();

export const LAPINS = PACK.id;
export const LAPINS_MANIFEST = PACK.manifest as PackManifest;
export const LAPINS_BYTES = PACK.bytes as number;
export const LAPINS_IMAGES = Object.keys(PACK.images as Record<string, unknown>).length;
export const OCEAN_MANIFEST: PackManifest = { ledgePack: 1, name: 'Océan', palette: { dark: { base: '#14222e', coral: '#4fc3d9' } } };

/** What is in `~/.ledge/packs` when the page opens. */
function first(): PackEntry[] {
  const lapins: PackEntry = { ok: true, id: LAPINS, manifest: LAPINS_MANIFEST };
  const ocean: PackEntry = { ok: true, id: 'ocean', manifest: OCEAN_MANIFEST };
  // Receiving Lapins as a file, or from the gallery: it is not installed yet.
  if (/^(zip-confirm|zip-refused|gallery|whats-up)/.test(SCENARIO) && SCENARIO !== 'gallery-installed') return [ocean];
  if (SCENARIO === 'empty') return [];
  return [lapins, ocean];
}
let installed = first();
// The pack worn, set before Desktop's pack store reads it (it does when its module loads): Lapins wherever it is installed.
try {
  if (q.get('view') === 'atelier' || installed.some(e => e.id === LAPINS)) localStorage.setItem('desktop.pack', LAPINS); else localStorage.removeItem('desktop.pack');
} catch { /* ignore */ }
const images = PACK.images as Record<string, { mime: string; data: string }>;

export const mockPacks = {
  list: () => installed,
  add(entry: PackEntry) { installed = [...installed.filter(e => e.id !== entry.id), entry].sort((a, b) => a.id.localeCompare(b.id)); },
  remove(id: string) { installed = installed.filter(e => e.id !== id); }
};
(window as unknown as { __mockPacks: typeof mockPacks }).__mockPacks = mockPacks;

const S = (id: string, name: string, tool: string, state: string, project: string): Session =>
  ({ id, name, tool, cwd: `/w/${project}`, project, title: name, tmuxSession: `ledge-${id}`, state, helpers: [], startedAt: T0, lastActivityAt: T0, source: 'launcher' }) as unknown as Session;
const sessions: Session[] = [
  S('otto', 'Otto', 'claude', 'working', 'ledge'), S('nova', 'Nova', 'codex', 'working', 'ledge'), S('vera', 'Vera', 'claude', 'idle', 'ledge'),
  S('mila', 'Mila', 'claude', 'working', 'website'), S('hugo', 'Hugo', 'cursor', 'idle', 'website'), S('lina', 'Lina', 'omp', 'idle', 'website')
];
const projects = { projects: [{ id: 'ledge', name: 'Ledge', color: 'blue', description: '', repos: [{ machine: 'local', path: '/w/ledge' }] }, { id: 'website', name: 'Website', color: 'green', description: '', repos: [{ machine: 'local', path: '/w/website' }] }], rules: [] };
// « Daemon trop ancien »: a daemon from before this proposal answers packs, not the new messages (its version says so).
const OLD = SCENARIO === 'old-daemon';
const snapshot = () => ({ type: 'snapshot', sessions, launcher: ['ledge'], daemon: { version: OLD ? '0.89.0' : '0.95.0', install: 'npm', systemd: true, packs: true, ping: true } });

type Msg = Record<string, any>;
class FakeSocket {
  readyState = 0;
  onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    const local = /127\.0\.0\.1:47831\/?$/.test(url);
    setTimeout(() => {
      if (!local) { this.readyState = 3; this.onclose?.(); return; }
      this.readyState = 1; this.onopen?.();
      this.push(snapshot()); this.push({ type: 'machines', machines: [{ id: 'local', label: 'WSL' }] }); this.push({ type: 'projects', projects });
      this.push({ type: 'island', prefs: null });
    }, 0);
  }
  push(m: Msg) { queueMicrotask(() => { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(m) }); }); }
  send(data: string) {
    let m: Msg; try { m = JSON.parse(data); } catch { return; }
    if (m.type === 'ping') this.push({ type: 'pong', requestId: m.requestId });
    if (m.type === 'packs.list') this.push({ type: 'packs.listed', rid: m.rid, dir: '/home/vous/.ledge/packs', packs: mockPacks.list() });
    if (m.type === 'packs.image') {
      const img = m.pack === LAPINS ? images[m.file] : undefined;
      this.push({ type: 'packs.image.result', rid: m.rid, ...(img ?? { reason: 'missing_image' }) });
    }
    if (m.type === 'chat.history') this.push({ type: 'chat.history', turns: [] });
  }
  close() { this.readyState = 3; }
}
(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
(window as unknown as Record<string, unknown>).__ledgeShells = { wsl: 'Ubuntu', powershell: false, cmd: false, gitBash: false };
