// Made-up mockups on the fake PC's disk, answered by the daemon's own code (packages/ledge/src/mobile/mockups.ts), so the phone meets its real
// keys, limits and pieces.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { PhoneClientMessage, PhoneServerMessage, ThreadItem } from '@ledge/protocol';
import { createMockupDates, createMockupKeys, sessionMockups } from '../../../packages/ledge/src/daemon/mockups';
import { createPhoneMockups, evidenceKey } from '../../../packages/ledge/src/mobile/mockups';

/** A page with its own style, script and picture beside it, and a screenshot of it. */
export const BOUQUET = {
  'bouquet.html': '<!doctype html><html lang="fr"><head><title>Atelier de fleurs · commande</title><link rel="stylesheet" href="bouquet/site.css"></head><body><h1>Composer un bouquet</h1>'
    + '<img src="bouquet/leaf.svg" alt="Feuille" width="40"><p>Trois tiges</p><button id="add">Ajouter une tige</button><p><a href="#delivery">Livraison</a></p><div style="height:1800px"></div><h2 id="delivery">Livraison samedi</h2><script src="bouquet/app.js"></script></body></html>',
  'bouquet/site.css': 'body{font-family:sans-serif;margin:24px;background:#fdf6ec;color:#3a2a1a}button{min-height:44px}',
  'bouquet/app.js': 'let n = 3; document.getElementById("add").onclick = () => { document.querySelector("p").textContent = `${++n} tiges`; };',
  'bouquet/leaf.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="green"/></svg>',
  'bouquet.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
} as const satisfies Record<string, string | Buffer>;
/** What a question of the card names as its evidence: its `evidenceKey` is `evidenceKey(BOUQUET_EVIDENCE)`. */
export const BOUQUET_EVIDENCE = 'docs/mockups/bouquet.html';
export { evidenceKey };

type Request = Extract<PhoneClientMessage, { type: 'mockups.list' | 'mockup.open' | 'mockup.part' | 'mockup.close' }>;
export const isMockupRequest = (m: PhoneClientMessage): m is Request => m.type === 'mockups.list' || m.type === 'mockup.open' || m.type === 'mockup.part' || m.type === 'mockup.close';

export interface FakeMockups { /** Answers through `send`, as the daemon does. */ receive(m: Request): void; /** The channel fell: every key is forgotten. */ gone(): void; stop(): void;
  /** Set: requests wait, unanswered, until it is unset. */ pause: boolean;
  /** Deletes a file, by its path below `docs/mockups/`. */ remove(file: string): void }

/** `files`: by their path below `docs/mockups/`. Every session has them in its project, and wrote those of `written` itself; every card gives the first page as evidence, from each seat of `givers`. */
export function fakeMockups(send: (m: PhoneServerMessage) => void, files: Readonly<Record<string, string | Buffer>> = BOUQUET, written: readonly string[] = [], givers: readonly string[] = ['design@fleurs']): FakeMockups {
  const repo = mkdtempSync(join(tmpdir(), 'ledge-fake-mockups-'));
  for (const [name, body] of Object.entries(files)) { const p = join(repo, 'docs', 'mockups', name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body); }
  const deps = { keys: createMockupKeys({ port: () => 0, allowOrigin: () => false }), dates: createMockupDates({ git: async () => null }), local: false };
  const wrote: ThreadItem[] = written.length === 0 ? [] : [{ kind: 'tool', id: 'w', at: new Date(0).toISOString(), turn: 1, tool: 'Write', label: 'Write', status: 'success', files: written.map(f => ({ path: join(repo, 'docs', 'mockups', f), change: 'add' as const })) }];
  const session = (all: boolean) => sessionMockups({ cwd: repo }, wrote, deps, all ? { all: true } : {});
  const host = createPhoneMockups({
    lists: {
      session: (_id, all) => session(all),
      async card() {
        // The first page given, not the first listed: the list goes by date, and these were all written at once.
        const page = Object.keys(files).find(f => f.endsWith('.html')), first = (await session(true)).items.find(i => i.name === page);
        return { items: first ? [{ ...first, source: 'evidence', seat: givers[0]!, ref: `docs/mockups/${first.name}`, ...(givers.length > 1 ? { givers: givers.map(seat => ({ seat, ref: `docs/mockups/${first.name}` })) } : {}) }] : [], more: 0 };
      }
    },
    send: (_device, m) => send(m), log: () => {}
  });
  let paused = false;
  const held: Request[] = [];
  return {
    receive(m) { if (paused) held.push(m); else host.receive('phone', m); },
    gone() { held.length = 0; host.deviceGone('phone'); },
    get pause() { return paused; },
    set pause(v) { paused = v; if (!v) for (const m of held.splice(0)) host.receive('phone', m); },
    remove: f => rmSync(join(repo, 'docs', 'mockups', f)),
    stop() { host.stop(); rmSync(repo, { recursive: true, force: true }); }
  };
}
