// TEMPORARY: a short real video of the phone app for the marketing site, and its stills. A guest of apps/mobile/e2e during the run.
// The story (#40, the app without « À toi » nor the chat, from 0.69.0): Sessions opens; Nova's command is allowed from its thread;
// the Rigs tab, its amber badge seen first, where pilot-lead's request gets its recommended answer (Face ID); back to Sessions.
// LANG_SHOT=fr (default) or LANG_SHOT=en picks the language of the app and of the data; the output goes under `$SITE_CAPTURE_OUT/<lang>`.
import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { HumanAsk, PhoneClientMessage, PhoneHarnessUsage, PhoneProject, PhoneServerMessage, PhoneSession, ThreadItem } from '@ledge/protocol';
import { copyFor } from '../src/copy';
import { forgeState, mr, pr } from '../test/model/forge-fixtures';
import { goal, kernelGraph, ledgeGraph, openrig, routing } from '../test/model/openrig-fixtures';
import { createDeviceCheck } from '../test/fakePc';
import { startHarness, type Harness } from './harness';

const LANG = process.env.LANG_SHOT === 'en' ? 'en' : 'fr';
const copy = copyFor(LANG);
const OUT = `${process.env.SITE_CAPTURE_OUT ?? '/tmp/ledge-site-capture'}/${LANG}`;
const FRAMES = `${OUT}/frames`;
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });

const { defaultBrowserType: _p, ...iPhone13 } = devices['iPhone 13'];
test.skip(({ browserName }) => browserName !== 'chromium', 'chromium only');

const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const monday = () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); return d.toISOString(); };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** The data's words, in the language of the run. */
const T = {
  fr: {
    otto: 'Préparer la 0.58', nova: 'Reconnexion SSH', luna: 'Page d’accueil', bix: 'Pagination de /invoices', mira: 'Mise en page mobile', pim: 'Documenter le protocole', rio: 'Accessibilité',
    lunaQ: 'Quel bandeau garder sur la page d’accueil ?', lunaO: ['L’ancien, raccourci', 'Le nouveau, avec la capture', 'Les deux, en test A/B'],
    novaThread: [
      'Corrige la reconnexion SSH après une coupure Wi-Fi.',
      'La reconnexion reprend la session tmux au lieu d’en ouvrir une nouvelle, avec trois essais espacés.\n\nJe lance les tests de Desktop pour vérifier.'
    ],
    ask: 'Fusionner #36 avant #37 ?', askBody: '#36 change l’ordre des sessions ; #37 en dépend. review-qa a accepté les deux.',
    askYes: 'Fusionner #36', askWait: 'Attendre'
  },
  en: {
    otto: 'Prepare 0.58', nova: 'SSH reconnect', luna: 'Homepage', bix: 'Paginate /invoices', mira: 'Mobile layout', pim: 'Document the protocol', rio: 'Accessibility',
    lunaQ: 'Which banner should the homepage keep?', lunaO: ['The old one, shortened', 'The new one, with the screenshot', 'Both, as an A/B test'],
    novaThread: [
      'Fix the SSH reconnect after a Wi-Fi drop.',
      'The reconnect now resumes the tmux session instead of opening a new one, with three spaced retries.\n\nI am running the Desktop tests to check.'
    ],
    ask: 'Merge #36 before #37?', askBody: '#36 changes the order of the sessions; #37 depends on it. review-qa accepted both.',
    askYes: 'Merge #36', askWait: 'Wait'
  }
}[LANG];

const projects: PhoneProject[] = [{ id: 'ledge', name: 'Ledge', color: 'blue' }, { id: 'website', name: 'Website', color: 'green' }];
const s = (id: string, name: string, extra: Partial<PhoneSession>): PhoneSession => ({
  id, name, tool: 'claude', project: 'ledge', projectId: 'ledge', repo: 'ledge', title: `${name} · ledge`, state: 'working', helpers: [],
  startedAt: at(-95), lastActivityAt: at(-1), unread: false, model: 'claude-opus-5-5', effort: 'high',
  context: { used: 74_000, window: 200_000, at: at(0) }, ...extra
} as PhoneSession);
const web = { project: 'website', projectId: 'website', repo: 'website' };

const sessions = (): PhoneSession[] => [
  s('otto', 'Otto', { state: 'waiting_permission', topic: T.otto, branch: 'release/0.58.0', unread: true, lastActivityAt: at(-2),
    pending: { key: 'h1', kind: 'permission', tool: 'Bash', text: 'git push origin main', source: 'hook', risk: 'high', riskReason: 'pushes' } }),
  s('nova', 'Nova', { state: 'waiting_permission', topic: T.nova, branch: 'fix/ssh-reconnect', unread: true, lastActivityAt: at(-4), context: { used: 121_000, window: 200_000, at: at(0) },
    pending: { key: 'p1', kind: 'permission', tool: 'Bash', text: 'pnpm --filter @ledge/desktop test', source: 'hook', risk: 'low', riskReason: 'read_only_command' } }),
  s('luna', 'Luna', { ...web, title: 'Luna · website', state: 'waiting_input', topic: T.luna, branch: 'feat/homepage', unread: true, lastActivityAt: at(-6), model: 'fable',
    pending: { key: 'q1', kind: 'question', text: T.lunaQ, source: 'hook', risk: 'low', riskReason: 'question', options: T.lunaO } }),
  s('bix', 'Bix', { state: 'working', topic: T.bix, branch: 'feat/invoices-pagination', lastActivityAt: at(0), context: { used: 92_000, window: 200_000, at: at(0) },
    doing: { tool: 'Bash', label: 'pnpm --filter api test', since: at(-1) } }),
  s('mira', 'Mira', { ...web, title: 'Mira · website', tool: 'codex', state: 'working', topic: T.mira, branch: 'fix/mobile-layout', model: undefined, effort: undefined, context: undefined, lastActivityAt: at(0),
    doing: { tool: 'Edit', label: 'src/components/Hero.astro', since: at(0) } }),
  s('pim', 'Pim', { state: 'idle', topic: T.pim, branch: 'docs/protocol', lastActivityAt: at(-18), context: { used: 31_000, window: 200_000, at: at(0) } }),
  s('rio', 'Rio', { ...web, title: 'Rio · website', state: 'idle', topic: T.rio, branch: 'feat/accessibility', lastActivityAt: at(-42), model: 'fable' })
];

const threads = (): Record<string, ThreadItem[]> => ({
  nova: [
    { kind: 'prompt', id: 'n1', at: at(-30), turn: 1, text: T.novaThread[0]! },
    { kind: 'tool', id: 'n2', at: at(-29), turn: 1, tool: 'Read', label: 'apps/desktop/src/ssh/reconnect.ts', status: 'success', durationMs: 300, files: [] },
    { kind: 'tool', id: 'n3', at: at(-20), turn: 1, tool: 'Edit', label: 'apps/desktop/src/ssh/reconnect.ts', status: 'success', durationMs: 900, files: [{ path: 'apps/desktop/src/ssh/reconnect.ts', change: 'edit' }] },
    { kind: 'reply', id: 'n4', at: at(-5), turn: 1, text: T.novaThread[1]! }
  ]
});

const usage: PhoneHarnessUsage[] = [{
  harness: 'claude', status: 'ok', readAt: at(-1),
  windows: [{ kind: 'five_hour', pct: 64, resetsAt: at(60) }, { kind: 'seven_day', pct: 58, resetsAt: monday() }, { kind: 'model', model: 'Opus', pct: 41, resetsAt: monday() }, { kind: 'model', model: 'Fable', pct: 20, resetsAt: monday() }]
}];

/** pilot-lead's urgent request, in the Rigs tab's « Demandes » (#40 D1). */
const ask = (): HumanAsk => ({
  id: 'qitem-20261128093000-5a1e7c2d9b4f8e10', kind: 'decision', alert: false, priority: 'urgent', from: { seat: 'pilot-lead@ledge-dev', rig: 'ledge-dev', role: 'pilot.lead' },
  summary: T.ask, body: T.askBody, bodyTruncated: false, detail: null, evidenceRef: null, createdAt: at(-3), updatedAt: at(-3),
  questions: [{ id: 'q', question: T.ask, options: [{ id: 'merge', label: T.askYes, recommended: true }, { id: 'wait', label: T.askWait, recommended: false }], answer: null }]
});

async function world(): Promise<Harness> {
  const h = await startHarness();
  const d = h.daemon;
  d.device = createDeviceCheck(h.url);
  Object.assign(d, { sessions: sessions(), projects, terminal: true, sessionClose: true, usage, threads: threads(), asks: [ask()], taskAnswer: true });
  const open = pr({ sessions: ['otto'], title: 'Batch 9: detached windows', updatedAt: at(-12) });
  const failed = mr({ sessions: ['luna'], title: 'Homepage: new banner', branch: 'feat/homepage', repo: 'team/website', id: 'gitlab.acme.dev/team/website#41', url: 'https://gitlab.acme.dev/team/website/-/merge_requests/41', pipeline: 'run', updatedAt: at(-50) });
  d.forge = { state: forgeState({ prs: [failed, open], followed: [] }), details: {}, logs: {} };
  d.openrig = {
    state: openrig(), graphs: { 'ledge-dev': ledgeGraph(), kernel: kernelGraph() },
    queues: { 'ledge-dev': { rows: [
      { id: 'qitem-20261111084549-0e470a9b31291e54', state: 'in-progress', summary: 'Paginate /invoices', from: 'pilot-lead@ledge-dev', to: 'dev-front@ledge-dev', createdAt: '2026-11-11 08:45:49', claimedAt: '2026-11-11 08:45:58', updatedAt: '2026-11-11 09:40:00', at: '2026-11-11T10:00:00.000Z' },
      { id: 'qitem-20261111104745-a24c6c604ba41ec6', state: 'pending', summary: 'Review the banner mockup', from: 'dev-front@ledge-dev', to: 'design-ux@ledge-dev', createdAt: '2026-11-11 10:47:45', updatedAt: '2026-11-11 10:47:45', at: '2026-11-11T10:50:00.000Z' }
    ], closed: [] } },
    permissions: { 'ledge-dev': openrig().rigs[1]!.nodes.map(n => ({ logicalId: n.logicalId, session: n.session, policySource: 'member_policy', policy: 'builtin:auto' })) },
    snapshots: { 'ledge-dev': [{ id: '01JC0000000000000000000001', kind: 'manual', status: 'complete', createdAt: '2026-11-11 10:42:00' }] },
    routing: routing().entries, goals: [goal()]
  };

  const raw = h.pc.send.bind(h.pc);
  h.pc.send = async (m: PhoneServerMessage) => {
    if (m.type === 'snapshot') return raw({ ...m, daemon: { ...m.daemon, launch: true, models: true, projectFolders: true }, ...(m.device ? { device: { ...m.device, recover: true as const } } : {}) });
    return raw(m);
  };
  // What the harness's daemon leaves unanswered: an OpenRig answer, taken and settled as the PC would.
  let seen = 0;
  const timer = setInterval(() => {
    while (seen < h.pc.received.length) {
      const m = JSON.parse(h.pc.received[seen++]!) as PhoneClientMessage;
      if (m.type === 'openrig.answer') {
        void (async () => {
          await sleep(400);
          d.asks = [];
          await raw({ type: 'openrig.answered', op: m.op, qitemId: m.qitemId, ok: true, outcome: 'answered' } as PhoneServerMessage);
          await raw({ type: 'operation.result', op: m.op, status: 'applied' });
          await sleep(1200);
          await raw({ type: 'openrig.asks', channel: { state: 'ready', person: null, slack: false }, asks: [] } as PhoneServerMessage);
        })().catch((e: unknown) => console.log(`openrig.answer failed: ${String(e)}`));
      }
    }
  }, 20);
  const close = h.close.bind(h);
  h.close = async () => { clearInterval(timer); await close(); };
  return h;
}

/** The finger: a translucent dot that glides to each tap and ripples there. */
async function finger(page: Page) {
  await page.evaluate(() => {
    // Styles through the CSSOM: the app's CSP refuses an injected <style>.
    const dot = document.createElement('div');
    dot.id = 'zz-finger';
    Object.assign(dot.style, { position: 'fixed', left: '0', top: '0', width: '34px', height: '34px', margin: '-17px 0 0 -17px', borderRadius: '50%', zIndex: '2147483647', pointerEvents: 'none',
      background: 'rgba(255,255,255,.42)', border: '1.5px solid rgba(255,255,255,.75)', boxShadow: '0 2px 10px rgba(0,0,0,.45)', opacity: '0',
      transform: 'translate(195px, 760px)', transitionProperty: 'transform, opacity, background-color', transitionTimingFunction: 'cubic-bezier(.4,0,.2,1)', transitionDuration: '500ms, 300ms, 120ms' });
    document.body.append(dot);
    const w = window as unknown as { zz: { at: [number, number]; move(x: number, y: number, ms?: number): void; ripple(): void; show(on: boolean): void; down(on: boolean): void } };
    w.zz = {
      at: [195, 760],
      move(x, y, ms = 500) { w.zz.at = [x, y]; dot.style.transitionDuration = `${ms}ms, 300ms, 120ms`; dot.style.transform = `translate(${x}px, ${y}px)`; },
      ripple() {
        const r = document.createElement('div');
        Object.assign(r.style, { position: 'fixed', left: `${w.zz.at[0]}px`, top: `${w.zz.at[1]}px`, width: '34px', height: '34px', margin: '-17px 0 0 -17px', borderRadius: '50%', zIndex: '2147483646', pointerEvents: 'none', border: '2px solid rgba(255,255,255,.85)' });
        document.body.append(r);
        r.animate([{ transform: 'scale(.7)', opacity: 0.9 }, { transform: 'scale(2.4)', opacity: 0 }], { duration: 500, easing: 'ease-out', fill: 'forwards' });
        setTimeout(() => r.remove(), 600);
      },
      show(on) { dot.style.opacity = on ? '1' : '0'; },
      down(on) { dot.style.backgroundColor = on ? 'rgba(255,255,255,.66)' : 'rgba(255,255,255,.42)'; }
    };
  });
}
type ZZ = { zz: { move(x: number, y: number, ms?: number): void; ripple(): void; show(on: boolean): void; down(on: boolean): void } };
const zz = (page: Page, fn: string, ...args: unknown[]) => page.evaluate(([f, a]) => { ((window as unknown as ZZ).zz as unknown as Record<string, (...x: unknown[]) => void>)[f as string]!(...(a as unknown[])); }, [fn, args] as const);

async function tap(page: Page, target: Locator, after = 900) {
  await expect(target).toBeVisible();
  const b = (await target.boundingBox())!;
  const x = Math.round(b.x + b.width / 2), y = Math.round(b.y + b.height / 2);
  await zz(page, 'show', true);
  await zz(page, 'move', x, y);
  await page.waitForTimeout(560);
  await zz(page, 'down', true);
  await zz(page, 'ripple');
  await page.waitForTimeout(90);
  await target.click();
  await zz(page, 'down', false);
  await page.waitForTimeout(after);
}

/** Signed in, paired, the accepts protected with the virtual authenticator, then « Voir les sessions ». */
async function pair(page: Page, h: Harness) {
  await page.addInitScript(l => { try { localStorage.setItem('ledge.theme', 'dark'); localStorage.setItem('mobile.lang', l); } catch { /* ignore */ } }, LANG);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true } });
  await page.goto(h.url, { waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: copy.login.github }).click();
  await page.getByRole('button', { name: copy.recover.code }).click();
  await h.pc.code();
  await page.getByRole('button', { name: copy.compare.same }).click();
  h.pc.ok();
  await page.getByRole('button', { name: copy.enroll.go }).click();
  await expect(page.getByText(copy.enroll.done)).toBeVisible();
  await page.getByRole('link', { name: copy.compare.seePending }).click();
  await expect(page.getByRole('link', { name: /Nova/ }).first()).toBeVisible();
  return cdp;
}

const GPU = ['--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer'];
const base = { ...iPhone13, locale: LANG === 'en' ? 'en-GB' : 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' as const, viewport: { width: 390, height: 844 } };
const only = process.env.ONLY ?? '';
test.use({ launchOptions: { args: ['--force-device-scale-factor=2', ...GPU] } });

test.describe('stills', () => {
  test.use({ ...base, deviceScaleFactor: 3, reducedMotion: 'reduce' });
  test('stills', async ({ page }) => {
    test.skip(only !== '' && only !== 'stills');
    test.setTimeout(180_000);
    const STILLS = `${OUT}/stills`;
    mkdirSync(STILLS, { recursive: true });
    const h = await world();
    try {
      const d = h.daemon;
      const open = pr({ sessions: ['otto'], title: 'Batch 9: detached windows', updatedAt: at(-12) });
      const review = pr({ id: 'github.com/acme/ledge#229', number: 229, ref: '#229', url: 'https://github.com/acme/ledge/pull/229', title: 'SSH reconnect after a Wi-Fi drop', branch: 'fix/ssh-reconnect', pipeline: 'run', approvals: { given: 0, required: 1 }, mergeable: false, openThreads: 2, sessions: ['nova'], updatedAt: at(-30) });
      const failed = mr({ sessions: ['luna'], title: 'Homepage: new banner', branch: 'feat/homepage', repo: 'team/website', id: 'gitlab.acme.dev/team/website#41', url: 'https://gitlab.acme.dev/team/website/-/merge_requests/41', updatedAt: at(-50) });
      const merged = pr({ id: 'github.com/acme/ledge#222', number: 222, ref: '#222', title: 'Seat terminal: capture and copy', state: 'merged', branch: 'feat/seat-term', url: 'https://github.com/acme/ledge/pull/222', sessions: [] });
      d.forge = { state: forgeState({ prs: [failed, open, review, merged], followed: [{ session: 'otto', forge: 'github', host: 'github.com', repo: 'acme/ledge' }, { session: 'luna', forge: 'gitlab', host: 'gitlab.acme.dev', repo: 'team/website' }] }), details: {}, logs: {} };
      await pair(page, h);
      const go = async (hash: string) => { await page.evaluate(x => { location.hash = x; }, hash); };
      const snap = async (name: string) => { await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))])); await page.waitForTimeout(500); await page.screenshot({ path: `${STILLS}/${name}.png` }); };
      // Sessions, home: also the video's poster (its first frame).
      await expect(page.locator('[data-route]')).toHaveAttribute('data-route', 'sessions');
      await snap('phone-sessions');
      await go('#/prs');
      await expect(page.locator('[data-pr]')).toHaveCount(3);
      await snap('phone-forge');
      await go('#/rigs/ledge-dev');
      await expect(page.getByRole('button', { name: copy.rigs.seatLabel('dev-front', copy.rigs.seatState.work) })).toBeVisible();
      await snap('phone-rig-detail');
    } finally { await h.close(); }
  });
});

test.describe('video', () => {
  test.use({ ...base, deviceScaleFactor: 2 });

  test('video', async ({ page }) => {
    test.skip(only !== '' && only !== 'video');
    test.setTimeout(180_000);
    const h = await world();
    try {
      const cdp = await pair(page, h);
      const nav = page.getByRole('navigation', { name: copy.nav.label });
      // The Rigs tab's amber badge is there before the tab is touched (design-ux, 12:56Z).
      await expect(nav.getByRole('link', { name: new RegExp(`^${copy.nav.rigs}`) }).locator('[data-badge="amber"]')).toBeVisible();
      await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]));
      await finger(page);
      await page.waitForTimeout(800);

      // Record: every frame the compositor makes, with its time.
      const frames: { file: string; ts: number }[] = [];
      cdp.on('Page.screencastFrame', (f) => {
        const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
        writeFileSync(`${FRAMES}/${file}`, Buffer.from(f.data, 'base64'));
        frames.push({ file, ts: f.metadata.timestamp ?? Date.now() / 1000 });
        void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      });
      await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 780, maxHeight: 1688, everyNthFrame: 1 });

      // 1 · Sessions; Nova's thread, its command allowed at its foot.
      await page.waitForTimeout(1200);
      await tap(page, page.getByRole('link', { name: /Nova/ }).first(), 900);
      await tap(page, page.getByRole('button', { name: copy.decide.allow, exact: true }), 1400);
      await tap(page, page.getByRole('link', { name: copy.nav.backTo.sessions! }), 700);
      // 2 · Rigs: pilot-lead's request in « Demandes », answered with its recommended option (Face ID), then its receipt.
      await tap(page, nav.getByRole('link', { name: new RegExp(`^${copy.nav.rigs}`) }), 1100);
      const block = page.getByRole('region', { name: copy.rigs.requests });
      await tap(page, block.getByRole('button', { name: new RegExp(`^${T.askYes}`) }), 300);
      const confirm = page.getByRole('button', { name: copy.confirm.go });
      if (await confirm.isVisible().catch(() => false)) await tap(page, confirm, 300);
      await page.waitForTimeout(2600);
      // 3 · Back to Sessions.
      await tap(page, nav.getByRole('link', { name: new RegExp(`^${copy.nav.sessions}`) }), 500);
      await zz(page, 'show', false);
      await page.waitForTimeout(900);

      await cdp.send('Page.stopScreencast');
      await page.waitForTimeout(200);
      const end = frames.at(-1)!.ts + 0.1;
      const list = frames.map((f, i) => `file '${FRAMES}/${f.file}'\nduration ${Math.max(0.001, (frames[i + 1]?.ts ?? end) - f.ts).toFixed(4)}`).join('\n') + `\nfile '${FRAMES}/${frames.at(-1)!.file}'\n`;
      writeFileSync(`${OUT}/frames.txt`, list);
      console.log(`frames: ${frames.length}, seconds: ${(end - frames[0]!.ts).toFixed(2)}`);
    } finally { await h.close(); }
  });
});
