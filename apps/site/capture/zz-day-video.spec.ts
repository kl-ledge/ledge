import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Browser, CDPSession, Page } from '@playwright/test';
import type { BoardCard, BrowserLive, ClientMessage, DaemonInfo, GalleryPack, HumanAsk, MobileState, PackManifest, Session, ThreadItem } from '@ledge/protocol';
import { test, expect, seedAtelier } from './fixtures';
import { eight as seats, fakeDaemon, fakeRemote, session, twoProjects } from './daemon';
import { walk as steps, WALK, type WalkStep } from './openrig-fixtures';
import { fakeVoice } from './voice';
import { LINKS, pushLinks, settled, stage } from './atelier-board';
import { installCursor, Pointer, record, VIDEO, L, EN, LEDGE_VERSION } from './zz-rec';

// TEMPORARY: the marketing site's captures of Missions, of the agent's browser and of the packs (a video each, and with ZZ_STILL=1 its
// poster at twice the size), then the three settings stills of the setup page. The stories are those of the « What's up ? » clips
// 0.86.0, 0.92.0 and 0.90.0, on the whole window and without captions: the page says them. Master copy in apps/site/capture;
// run-day.sh copies it into apps/desktop/e2e, runs it and removes it. Invented site, people and requests only; the pack installed is
// the gallery's own « Lapins & cochons d'Inde » (CC-BY-4.0), read at recording time from PACKS (default ~/.ledge/packs).
const STILL = !!process.env.ZZ_STILL;
test.use({ timezoneId: 'America/New_York', viewport: { width: 1440, height: 900 }, deviceScaleFactor: STILL ? 2 : 1, launchOptions: { args: process.env.ZZ_GPU_OFF ? ['--disable-gpu', '--disable-gpu-compositing', '--disable-software-rasterizer'] : [] } });
test.setTimeout(150_000);

/** The two projects' agents, on the topics of the site's other captures. */
const TOPICS: Record<string, string> = L({
  otto: 'Câbler la liste des sessions', nova: 'Reconnexion ssh du fleet', pim: 'Mouvement des mascottes', bix: 'Documenter le protocole',
  echo: 'Tests des notifications', luna: 'Nouvelle page d’accueil', milo: 'Mise en page mobile', rio: 'Accessibilité du site'
}, {
  otto: 'Wire the session list', nova: 'Fleet ssh reconnect', pim: 'Mascot motion', bix: 'Document the protocol',
  echo: 'Notification tests', luna: 'New home page', milo: 'Mobile layout', rio: 'Site accessibility'
});
/** Not all on Claude Code: the board shows each tool's logo, or its mascot. */
const TOOLS: Partial<Record<string, Session['tool']>> = { pim: 'codex', echo: 'omp', milo: 'codex', rio: 'cursor' };
const eight = seats.map(s => ({ ...s, tool: TOOLS[s.id] ?? s.tool, topic: TOPICS[s.id] ?? s.project, title: `${s.name} · ${TOPICS[s.id] ?? s.project}` })) as Session[];

const pauseOn = (page: Page) => (ms: number) => page.waitForTimeout(STILL ? Math.min(ms, 250) : ms);
/** The film of a story, or its poster alone: `poster()` answers true when the story can stop there. */
async function film(page: Page, name: string) {
  const stop = STILL ? null : await record(page, name, { crf: 21 });
  return {
    poster: async (): Promise<boolean> => {
      if (stop) return false;
      await page.waitForTimeout(700);
      await page.evaluate(() => document.getElementById('zz-cursor')?.remove());
      await page.screenshot({ path: `${VIDEO}desktop-${name}.png` });
      return true;
    },
    stop: async () => { await stop?.(); }
  };
}
async function look(page: Page): Promise<void> {
  await seedAtelier(page);
  await page.addInitScript(lang => { try { localStorage.setItem('desktop.lang', lang); localStorage.setItem('desktop.theme', 'dark'); } catch { /* ignore */ } }, EN ? 'en' : 'fr');
}
async function open(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  await page.evaluate(() => document.fonts.ready);
}

// ── Missions ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The walkthrough's French texts in English, longest first so that a title inside a sentence is not translated alone. */
const WORDS: Record<string, string> = {
  'Exporter les rapports en CSV, avec le même filtre de dates que l’écran.': 'Export the reports as CSV, with the same date filter as the screen.',
  'Exporter les rapports en CSV': 'Export the reports as CSV', 'Écrire le fichier CSV': 'Write the CSV file', 'Tester l’export dans Chrome': 'Test the export in Chrome',
  'Écrire la page d’aide de l’export': 'Write the export help page', 'Tests de l’export faits': 'Export tests done', 'Export CSV prêt': 'CSV export ready',
  'PR #21 ouverte, CI verte.': 'PR #21 open, CI green.', 'Autoriser : ': 'Allow: ', 'personne n’y travaille': 'nobody is on it',
  'Les rapports s’exportent en CSV depuis l’écran, avec le filtre de dates en cours.': 'The reports export as CSV from the screen, with the current date filter.',
  'Vérifié': 'Checked', '| Cas | Lignes | Résultat |': '| Case | Rows | Result |', 'Un mois': 'One month', '| 1 240 | bon |': '| 1,240 | good |', 'Aucun rapport': 'No report', 'en-têtes seuls': 'headers only',
  'le fichier s’ouvre dans Excel ;': 'the file opens in Excel;', 'la page d’aide explique l’export.': 'the help page explains the export.', 'La PR #21 attend ta fusion.': 'PR #21 is waiting for you to merge it.',
  'Watcher de dossier': 'Folder watcher', 'Le watcher voit les nouveaux fichiers ; reste à les compter dans le journal de la session quand le dossier en reçoit plusieurs d’un coup': 'The watcher sees new files; counting them in the session log is left, when several arrive at once',
  'Tests d’intégration Mica': 'Mica integration tests', 'Miniatures au premier scan': 'Thumbnails on first scan', 'Spec du lot 1': 'Spec of batch 1', 'Spec relue, prête pour le plan': 'Spec reviewed, ready for the plan',
  'Bloc de code qui dépasse à 1280 px': 'Code block overflowing at 1280 px', 'Doc d’installation à jour': 'Install guide up to date', 'Captures du site': 'Site captures', 'Migration des jetons de couleur': 'Colour token migration',
  'la CI': 'the CI', 'Nom du fichier exporté': 'Name of the exported file', 'Saut de ligne des blocs': 'Line breaks in blocks', 'PR #10 fusionnée après relecture': 'PR #10 merged after review', 'Ancien thème clair': 'Old light theme',
  'remplacé par le DS': 'replaced by the DS', 'Hold · lot 1': 'Hold · batch 1', 'Ledge · fil de session #258': 'Ledge · session thread #258'
};
const say = (s: string) => (EN ? Object.entries(WORDS).sort((a, b) => b[0].length - a[0].length).reduce((t, [fr, en]) => t.replaceAll(fr, en), s).replaceAll(' ?', '?') : s);
const ID = 'qitem-ledge-req-csv', RUN = WALK.run.replace('--filter hold', '--filter web');
function walk(step: WalkStep): ReturnType<typeof steps> {
  const w = JSON.parse(say(JSON.stringify(steps(step, ID)).replaceAll('hold-dev', 'web-dev').replaceAll('--filter hold', '--filter web'))) as ReturnType<typeof steps>;
  const d = w.details[ID]!;
  // The story goes from the permission to the end: the refusal and the attachment of the longer walkthrough are not part of it.
  d.thread = d.thread.filter(e => e.permission !== 'refused');
  if (d.request) d.request.answers = d.request.answers.filter(a => a.permission !== 'refused');
  delete d.attached;
  return w;
}
const node = (logicalId: string, seat: string) => ({ logicalId, session: seat, runtime: 'claude-code', model: null, sessionStatus: 'running', lifecycleState: 'running', activity: 'idle', stopped: false, work: 0 });
const web = { id: '1', name: 'web-dev', status: 'running', lifecycleState: 'running', seats: 2, running: 2, attention: 0, uptime: '1h', snapshot: null, nodes: [node('dev.build', 'dev-build@web-dev'), node('dev.qa', 'qa@web-dev')] };
const RIGS = { installed: true, version: '0.8.1', daemon: { state: 'running', pid: 1, port: 7433 }, kernel: { state: 'ready' }, at: new Date().toISOString(), rigs: [web] };
const seat = (name: string, command?: string): Session => session(name, { name, title: name, state: command ? 'waiting_permission' : 'working', rig: { seat: `${name}@web-dev`, name: 'web-dev' },
  ...(command ? { pending: { kind: 'permission' as const, text: command, tool: 'Bash', source: 'hook' as const, whole: true as const } } : {}) });

test('missions', async ({ page }) => {
  await look(page);
  await installCursor(page, { x: 900, y: 760 });
  const start = walk('sent'), pause = pauseOn(page), title = say(WALK.title);
  const daemon = await fakeDaemon(page, [seat('qa'), seat('dev-build')], {
    projects: twoProjects, openrig: RIGS as never, machines: [{ id: 'local', label: 'WSL' }],
    daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, openrig: true, openrigAsks: true, openrigBoard: true, openrigTasks: true, openrigRig: true, ping: true } as DaemonInfo,
    asks: { channel: { state: 'ready', person: { address: 'ledge@external', name: 'ledge' }, slack: false }, asks: [] },
    board: { board: start.board, details: start.details }
  });
  await open(page);
  await page.getByRole('navigation', { name: L('Barre d’activité', 'Activity bar') }).getByRole('button', { name: L('Rigs OpenRig', 'OpenRig rigs') }).click();
  await page.getByRole('navigation', { name: L('Sections d’OpenRig', 'OpenRig sections') }).getByRole('button', { name: /^Missions/ }).click();
  const card = page.locator('.orb .kc').filter({ hasText: title });
  await expect(card).toBeVisible();
  const p = new Pointer(page, 900, 760);
  await p.park();
  await pause(900);
  const shot = await film(page, 'missions');
  const now = (step: WalkStep) => daemon.rows(walk(step));
  const panel = page.getByRole('complementary', { name: L(`Carte : ${title}`, `Card: ${title}`) });
  // The request just became a card; then two agents work on it.
  await pause(1800);
  now('parallel');
  await pause(1700);
  await p.click(card.locator('.kc-t'), 900);
  await expect(panel.locator('.orb-doing')).toHaveCount(2);
  await pause(1900);
  // One of them asks for a permission: read, then answered from the card.
  daemon.upsert(seat('qa', RUN));
  now('permission');
  const allow = panel.getByRole('button', { name: L('Autoriser une fois', 'Allow once') });
  await expect(allow).toBeVisible();
  if (await shot.poster()) return;
  await pause(1700);
  await p.click(allow, 1000);
  await expect.poll(() => daemon.received.filter(m => m.type === 'openrig.answer').length).toBe(1);
  daemon.upsert(seat('qa'));
  now('allowed');
  await pause(1500);
  now('resumed');
  await expect(panel.locator('.orb-doing')).toHaveCount(2);
  await pause(1900);
  // Delivered, with its report.
  now('delivered');
  await pause(1500);
  await p.click(panel.getByRole('tab', { name: L('Livrables', 'Deliverables') }), 900);
  await pause(3200);
  await shot.stop();
});

// ── The agent's browser ─────────────────────────────────────────────────────────────────────────────────────────────────
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const SITE = L('https://intranet.exemple.be', 'https://intranet.example.com');
const W = 1280, H = 800;
/** The agent's page, a real page of this run: a sign-in, then the intranet once signed in. */
const PAGE = `<!doctype html><html lang="${L('fr', 'en')}"><head><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;height:100vh;font:24px/1.45 system-ui,sans-serif;background:#eef1f6;color:#1b2230;display:grid;place-items:center}
form,.in{width:620px;background:#fff;border:1px solid #d9dfea;border-radius:18px;padding:40px 46px;display:flex;flex-direction:column;gap:16px}
h1{margin:0 0 6px;font-size:34px}label{font-size:20px;color:#58627a}input{width:100%;height:60px;margin-top:6px;padding:0 16px;font:inherit;border:2px solid #c3cbdb;border-radius:10px;outline:none}
input:focus{border-color:#3459c9}button{height:62px;margin-top:10px;border:0;border-radius:10px;background:#3459c9;color:#fff;font:600 24px system-ui}
.in{width:900px;display:none}.row{display:flex;justify-content:space-between;padding:14px 0;border-top:1px solid #e3e8f1}.row span{color:#58627a}.row b{color:#3459c9}</style></head><body>
<form id="f"><h1>${L('Intranet · Connexion', 'Intranet · Sign in')}</h1><label>${L('Identifiant', 'User name')}<input id="u" autocomplete="off"></label><label>${L('Mot de passe', 'Password')}<input id="p" type="password"></label><button>${L('Se connecter', 'Sign in')}</button></form>
<div class="in" id="i"><h1>${L('Tableau de bord · sam.exemple', 'Dashboard · sam.example')}</h1><div class="row"><b id="nov">${L('Rapport de novembre', 'November report')}</b><span>${L('prêt', 'ready')}</span></div><div class="row">${L('Rapport de décembre', 'December report')}<span>${L('en préparation', 'in progress')}</span></div><div class="row">Exports<span>12</span></div></div>
<script>f.onsubmit=e=>{e.preventDefault();f.style.display='none';i.style.display='flex';window.signedIn=true}</script></body></html>`;
const REPORT = L('Rapport de novembre', 'November report');
const OTTO = session('otto', { name: 'Otto', project: 'website', cwd: '/w/intranet', title: `Otto · ${REPORT}`, topic: REPORT, state: 'waiting_input' });
const call = (id: string, s: number, short: string, label: string, input: object): ThreadItem =>
  ({ kind: 'tool', id, at: ago(s), turn: 1, tool: `mcp__playwright__${short}`, label, input: JSON.stringify(input, null, 2), status: 'success', files: [] }) as ThreadItem;
const thread: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: ago(200), turn: 1, text: L('Récupère le rapport de novembre sur l’intranet.', 'Get the November report from the intranet.') },
  call('n1', 190, 'browser_navigate', `${SITE.slice(8)}/reports`, { url: `${SITE}/reports` }),
  call('s1', 185, 'browser_snapshot', 'page', {}),
  { kind: 'reply', id: 'r1', at: ago(180), turn: 1, text: L('L’intranet demande une connexion. La page est ouverte : prenez la main dans l’onglet Navigateur, connectez-vous, puis dites-moi quand c’est fait.', 'The intranet asks to sign in. The page is open: take control in the Browser tab, sign in, then tell me when it is done.') } as ThreadItem
];
const live = (extra: Partial<BrowserLive> = {}): Omit<BrowserLive, 'type'> => ({ id: 'otto', state: 'live', tabs: 1, url: `${SITE}/login`, title: L('Connexion', 'Sign in'), since: ago(190), ...extra });

test('browser', async ({ page, browser }) => {
  const agent: Page = await browser.newPage({ viewport: { width: W, height: H } });
  await agent.setContent(PAGE);
  const cdp: CDPSession = await agent.context().newCDPSession(agent);
  const still = async () => (await agent.screenshot({ type: 'jpeg', quality: 82 })).toString('base64');
  await look(page);
  await installCursor(page, { x: 620, y: 620 });
  const d = await fakeDaemon(page, [OTTO, ...eight.filter(s => s.id !== 'otto')], { projects: twoProjects, threads: { otto: thread }, machines: [{ id: 'local', label: 'WSL' }],
    daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, browserLive: true, browserHand: true } as DaemonInfo, browsers: { otto: { live: live(), frame: await still() } } });
  // The daemon's side of the hand: who holds it, the input played on the agent's page, a frame after it.
  let seen = 0, held = false, dirty = false, busy = false, replied = false;
  const frame = async () => d.push({ type: 'browser.frame', id: 'otto', data: await still(), at: new Date().toISOString(), width: W, height: H, live: true });
  const pump = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      for (; seen < d.received.length; seen++) {
        const m = d.received[seen] as ClientMessage;
        if (m.type === 'browser.take') { held = true; d.push({ type: 'browser.hand', id: 'otto', holder: 'you' }); dirty = true; }
        if (m.type === 'browser.give') { held = false; d.push({ type: 'browser.hand', id: 'otto', holder: 'none', ended: 'given' }); }
        if (m.type === 'session.reply') replied = true;
        if (m.type === 'browser.input' && held) {
          const { kind, ...params } = m.input as { kind: string } & Record<string, unknown>;
          if (kind === 'mouse') await cdp.send('Input.dispatchMouseEvent', params as never);
          if (kind === 'key') await cdp.send('Input.dispatchKeyEvent', params as never);
          if (kind === 'text') await cdp.send('Input.insertText', params as never);
          dirty = true;
        }
      }
      if (dirty) { dirty = false; await frame(); }
    } finally { busy = false; }
  }, 60);
  try {
    await open(page);
    await page.locator('.ide-explorer').getByRole('button', { name: /^Otto/ }).first().click();
    await expect(page.locator('.session-page').first()).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('Control+b');
    await page.locator('.ide-pane:visible .ide-bar-browser').click();
    await expect(page.locator('.browser-screen.live img')).toBeVisible({ timeout: 20_000 });
    const pause = pauseOn(page), pane = page.locator('aside.side-pane');
    const p = new Pointer(page, 620, 620);
    await p.park();
    await pause(900);
    const shot = await film(page, 'browser');
    const clickAt = async (sel: string, ms: number) => {
      // The centre of an element of the agent's page, where Desktop draws it, letterbox included.
      const r = (await agent.locator(sel).boundingBox())!, img = (await page.locator('.browser-screen.hand img').boundingBox())!;
      const k = Math.min(img.width / W, img.height / H), ox = img.x + (img.width - W * k) / 2, oy = img.y + (img.height - H * k) / 2;
      await p.to(ox + (r.x + r.width / 2) * k, oy + (r.y + r.height / 2) * k, ms);
      await pause(200); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up();
      await page.waitForTimeout(250);
    };
    await pause(2200);
    await p.click(pane.getByRole('button', { name: L('Prendre la main', 'Take control') }), 1000);
    await expect(page.locator('.browser-screen.hand img')).toBeVisible();
    await pause(1300);
    await clickAt('#u', 800);
    await page.keyboard.type(L('sam.exemple', 'sam.example'), { delay: 100 });
    await pause(300);
    await clickAt('#p', 600);
    await page.keyboard.type('password', { delay: 90 });
    await pause(400);
    if (await shot.poster()) return;
    await clickAt('button', 700);
    await expect.poll(() => agent.evaluate(() => (window as unknown as { signedIn?: boolean }).signedIn === true)).toBe(true);
    // The page's new address comes with its image, as the daemon sends them.
    d.browser(live({ url: `${SITE}/reports`, title: L('Tableau de bord', 'Dashboard') }), await still());
    await pause(1700);
    await p.click(pane.getByRole('button', { name: L('Rendre la main', 'Give control back') }), 900);
    const tell = page.locator('.browser-tell');
    await expect(tell).toBeVisible();
    await pause(1500);
    await p.click(tell.getByRole('button', { name: L('Envoyer', 'Send') }), 800);
    await expect.poll(() => replied).toBe(true);
    // Otto goes on, signed in.
    d.item('otto', { kind: 'prompt', id: 'p2', at: new Date().toISOString(), turn: 2, text: L('C’est fait, je suis connecté.', 'Done, I’m signed in.') } as ThreadItem);
    d.upsert({ ...OTTO, state: 'working' });
    await p.to(620, 620, 900);
    d.item('otto', { ...call('c1', 0, 'browser_click', REPORT, { element: REPORT, ref: 'e7' }), turn: 2 } as ThreadItem);
    await agent.evaluate(() => { const n = document.getElementById('nov'); if (n) n.style.textDecoration = 'underline'; });
    await frame();
    await pause(3000);
    await shot.stop();
  } finally { clearInterval(pump); await agent.close(); }
});

// ── Packs ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const PACK = 'lapins-cochons-dinde';
const MIME = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' } as const;
type Images = Record<string, { mime: 'image/png' | 'image/webp' | 'image/jpeg'; data: string }>;
/** The invented second pack of the gallery: colours alone, a dark sea. */
const OCEAN = { ledgePack: 1, name: L('Océan', 'Ocean'), palette: { dark: { base: '#10212e', coral: '#4fc3d9' } } } as PackManifest;

/** A pack's preview, drawn as the gallery's robot draws it (e2e/gallery-preview.spec.ts): the Atelier wearing it, the scenery alone. */
async function preview(browser: Browser, id: string, manifest: PackManifest, images: Images, theme: 'dark' | 'light'): Promise<Images[string]> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, reducedMotion: 'reduce', baseURL: test.info().project.use.baseURL! });
  await look(page);
  await page.addInitScript(([worn, th]) => { try { localStorage.setItem('desktop.pack', worn!); localStorage.setItem('desktop.theme', th!); } catch { /* ignore */ } }, [id, theme] as const);
  await fakeDaemon(page, eight.map(s => ({ ...s, state: s.state === 'idle' ? 'idle' as const : 'working' as const })), { projects: twoProjects,
    daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, packs: true } as DaemonInfo, packs: { dir: '/home/me/.ledge/packs', list: [{ ok: true, id, manifest }], images } });
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('data-pack', '');
  await expect(stage(page)).toBeVisible();
  await settled(page);
  await page.waitForTimeout(1200);
  await page.addStyleTag({ content: '.zoom-controls, .board-hint { visibility: hidden }' });
  const data = (await stage(page).screenshot()).toString('base64');
  await page.close();
  return { mime: 'image/png', data };
}

test('packs', async ({ page, browser }) => {
  const dir = join(process.env.PACKS ?? join(homedir(), '.ledge', 'packs'), PACK);
  const manifest = JSON.parse(readFileSync(join(dir, 'pack.json'), 'utf8')) as PackManifest;
  const pictures = readdirSync(dir).filter(f => /\.(png|webp|jpe?g)$/i.test(f));
  const images = Object.fromEntries(pictures.map(f => [`${PACK}/${f}`, { mime: MIME[f.split('.').pop()!.toLowerCase() as keyof typeof MIME], data: readFileSync(join(dir, f)).toString('base64') }]));
  const lapins: GalleryPack = { id: PACK, name: manifest.name, author: '@Kruril', themes: ['dark', 'light'], images: pictures.length, bytes: pictures.reduce((n, f) => n + statSync(join(dir, f)).size, 0), version: 1, ledgePack: 1,
    zip: `packs/${PACK}/${PACK}.zip`, sha256: 'a'.repeat(64), previews: { dark: `packs/${PACK}/dark.png`, light: `packs/${PACK}/light.png` }, license: 'CC-BY-4.0', added: '2026-12-26',
    about: L('Une prairie, des enclos de foin et une famille de lapins et de cochons d’Inde qui se partagent les agents. Chaque agent garde le même animal.', 'A meadow, hay pens and a family of rabbits and guinea pigs who share the agents. Each agent keeps the same animal.') };
  const ocean: GalleryPack = { id: 'ocean', name: L('Océan', 'Ocean'), author: '@mila-r', themes: ['dark'], images: 18, bytes: 310_000, version: 1, ledgePack: 1,
    zip: 'packs/ocean/ocean.zip', sha256: 'b'.repeat(64), previews: { dark: 'packs/ocean/dark.png' }, license: 'CC-BY-4.0', added: '2026-12-12' };
  const previews = { [`${PACK}/dark`]: await preview(browser, PACK, manifest, images, 'dark'), [`${PACK}/light`]: await preview(browser, PACK, manifest, images, 'light'), 'ocean/dark': await preview(browser, 'ocean', OCEAN, {}, 'dark') };
  await look(page);
  await page.addInitScript(() => { window.open = () => null; });
  await installCursor(page, { x: 760, y: 640 });
  const daemon = await fakeDaemon(page, eight, {
    projects: twoProjects, machines: [{ id: 'local', label: 'WSL' }],
    daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, packs: true, packsFile: true, packsGallery: true, packsShare: true } as DaemonInfo,
    packs: { dir: '/home/me/.ledge/packs', list: [], images, gallery: { index: [lapins, ocean], manifests: { [PACK]: manifest }, download: 'ok', downloadMs: 1200,
      previews } }
  });
  await open(page);
  await expect(page.locator('.ide-atelier button[data-agent]').first()).toBeVisible();
  pushLinks(daemon, LINKS());
  await expect(page.locator('.board-lines path')).toHaveCount(LINKS().length);
  await page.getByRole('button', { name: L(/Ajuster/, /Fit/) }).click();
  await settled(page);
  const pause = pauseOn(page), p = new Pointer(page, 760, 640);
  await p.park();
  await pause(1200);
  const shot = await film(page, 'packs');
  const tab = page.locator('.ide-dockview .dv-tab').filter({ has: page.locator('.tab-name', { hasText: /^Atelier/ }) });
  await pause(1800);
  await page.keyboard.press('Control+Comma');
  await p.click(page.getByRole('navigation', { name: L('Sections des réglages', 'Settings sections') }).getByRole('button', { name: L(/^Apparence/, /^Appearance/) }), 900);
  const discover = page.locator('.pk-row').getByRole('button', { name: L('Découvrir des packs', 'Discover packs') });
  await expect(discover).toBeVisible();
  await pause(500);
  await p.click(discover, 900);
  const box = page.locator('.modal.pk-dlg');
  await expect(box.locator('.pk-g:not(.skel) .pk-prev img')).toHaveCount(2);
  await pause(1500);
  await p.click(box.locator('.pk-g').filter({ hasText: manifest.name }).locator('.pk-open'), 900);
  await expect(box.locator('.pk-detail .pk-prev img')).toBeVisible();
  await pause(1500);
  await p.click(box.locator('.pk-detail').getByRole('button', { name: L('Installer', 'Install'), exact: true }), 900);
  await expect(page.locator('html')).toHaveAttribute('data-pack', '', { timeout: 6000 });
  await pause(1300);
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await p.click(tab, 900);
  await expect(page.locator('.board-zone [data-agent] .board-pet')).toHaveCount(eight.length);
  await p.to(760, 640, 800);
  if (STILL) await expect(page.locator('.toast-region .toast')).toHaveCount(0, { timeout: 15_000 });
  if (await shot.poster()) return;
  await pause(3600);
  await shot.stop();
});

// ── The setup page's stills ─────────────────────────────────────────────────────────────────────────────────────────────
const LINK: MobileState = { enabled: true, relayUrl: L('https://relais.exemple.com', 'https://relay.example.com'), account: { login: 'octocat', accountId: '42' }, signin: null, signinError: null, link: { state: 'online' }, devices: [],
  pairings: [{ id: 'fp-new', label: 'iPhone · Safari', code: '483920', expiresAt: new Date(Date.now() + 9 * 60_000).toISOString(), state: 'confirm' }] };
async function settings(page: Page, section: string) {
  // A smaller window, without its side bar: the settings are read on a phone too.
  await page.setViewportSize({ width: 1120, height: 700 });
  await page.keyboard.press('Control+Comma');
  await page.locator('.settings-nav').getByRole('button', { name: new RegExp(`^${section}`) }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
  await page.keyboard.press('Control+b');
  await page.evaluate(() => document.fonts.ready);
}
const keep = async (page: Page, name: string) => { await page.mouse.move(0, 0); await page.waitForTimeout(700); await page.screenshot({ path: `${VIDEO}setup-${name}.png` }); };

test('setup: phone', async ({ page }) => {
  test.skip(!STILL, 'a still');
  await look(page);
  const d = await fakeDaemon(page, eight, { projects: twoProjects, machines: [{ id: 'local', label: 'WSL' }], daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true } as DaemonInfo });
  await open(page);
  await settings(page, L('Accès mobile', 'Mobile access'));
  d.push({ type: 'mobile', state: LINK });
  await expect(page.getByRole('button', { name: L('Approuver', 'Approve') }).first()).toBeVisible();
  await keep(page, 'phone');
});
test('setup: machines', async ({ page }) => {
  test.skip(!STILL, 'a still');
  const alias = L('mon-serveur', 'my-server'), daemon = { version: LEDGE_VERSION, install: 'npm', systemd: true } as DaemonInfo;
  await look(page);
  await fakeRemote(page, alias, [session('ada', { name: 'Ada', project: 'website', cwd: '/srv/website', state: 'working' })], { daemon });
  await fakeDaemon(page, eight, { projects: twoProjects, machines: [{ id: 'local', label: 'WSL' }, { id: 'srv', label: L('Serveur', 'Server'), ssh: alias }], daemon });
  await open(page);
  await settings(page, 'Machines');
  await expect(page.locator('.settings-page').getByText(alias).first()).toBeVisible();
  await expect(page.locator('.settings-page').getByText(L(/^Connectée/, /^Connected/))).toHaveCount(2, { timeout: 15_000 });
  await keep(page, 'machines');
});
test('setup: dictation', async ({ page }) => {
  test.skip(!STILL, 'a still');
  const TURBO = 1_624_555_275;
  await look(page);
  await page.addInitScript(() => { try { localStorage.setItem('ledge.dictation', JSON.stringify({ enabled: false, vocabulary: ['OpenRig', 'worktree', 'pnpm', 'vitest'] })); } catch { /* ignore */ } });
  await fakeVoice(page, { status: { available: true, models: { turbo: false, small: false }, loaded: null, accel: null, accelReason: null, download: null },
    probe: { gpu: 'AMD Radeon RX 7900 XTX', freeBytes: 210e9 + TURBO, needBytes: TURBO + 2 ** 30, metered: false, folder: 'C:\\Users\\me\\AppData\\Local\\Ledge\\models' }, devices: [{ id: 'usb', name: L('Micro USB', 'USB microphone') }] });
  await fakeDaemon(page, eight, { projects: twoProjects, machines: [{ id: 'local', label: 'WSL' }], daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true } as DaemonInfo });
  await open(page);
  await settings(page, L('Dictée', 'Dictation'));
  await keep(page, 'dictation');
});

// ── GitHub issues on the Missions board: a still only, in a smaller window so that the cards can be read on the page ──
test.describe('issues', () => {
  test.skip(!STILL, 'a still, not a film');
  test.use({ viewport: { width: 1200, height: 560 } });
  test('issues', async ({ page }) => {
    await look(page);
    const min = (n: number) => ago(n * 60), LEAD = 'orch-lead@web-dev';
    const github = (number: number, author: string) => ({ number, url: `https://github.com/${L('exemple', 'example')}/atelier/issues/${number}`, author });
    const TITLE = L('Le bouton Exporter est invisible en sombre', 'Export button invisible in dark mode');
    const ASK = L('Garder l’ancien format des dates ?', 'Keep the old date format?');
    const card = (id: string, extra: object) => ({ id, asks: [], updates: 0, lead: LEAD, holder: { seat: LEAD }, ...extra }) as unknown as BoardCard;
    const ask: HumanAsk = {
      id: 'ask-45', kind: 'decision', alert: false, priority: 'routine', from: { seat: LEAD, rig: 'web-dev', role: 'orch.lead' }, summary: ASK, body: ASK, bodyTruncated: false, detail: null, evidenceRef: null,
      createdAt: min(2), updatedAt: min(2), questions: [{ id: 'q', question: ASK, options: [{ id: 'y', label: L('Oui', 'Yes'), recommended: true }, { id: 'n', label: L('Non', 'No'), recommended: false }], answer: null }]
    };
    const cards = [
      card('q43', { column: 'running', kind: 'working', since: min(6), title: TITLE, holder: { seat: 'dev-build@web-dev', activity: 'running' }, issue: github(43, 'camille') }),
      card('q45', { column: 'mine', kind: 'question', since: min(2), title: L('Les dates de l’export ne se trient pas', 'The dates in the export do not sort'), asks: [ask.id], waitsOn: { kind: 'question', text: ASK, qitemId: ask.id, at: min(2) }, issue: github(45, 'sacha') }),
      card('q46', { column: 'waiting', kind: 'unclaimed', since: min(1), title: L('Plantage à l’ouverture d’un gros fichier', 'Crash when opening a large file'), issue: github(46, 'robin') }),
      card('q41', { column: 'delivered', kind: 'delivered', since: min(40), title: L('La date du rapport a un jour de retard', 'The report date is one day late'), fact: L('PR #47 fusionnée', 'PR #47 merged'), issue: github(41, 'noa') })
    ];
    await fakeDaemon(page, [seat('qa'), seat('dev-build')], {
      projects: twoProjects, openrig: RIGS as never, machines: [{ id: 'local', label: 'WSL' }],
      daemon: { version: LEDGE_VERSION, install: 'npm', systemd: true, openrig: true, openrigAsks: true, openrigBoard: true, openrigTasks: true, openrigRig: true, ping: true } as DaemonInfo,
      asks: { channel: { state: 'ready', person: { address: 'ledge@external', name: 'ledge' }, slack: false }, asks: [ask] },
      board: {
        board: { openrig: 'ok', gate: { state: 'ready', isDefault: true, appAnswers: true, lastEventAt: ago(0) }, missions: [], cards },
        details: {}
      }
    } as never);
    await open(page);
    await page.getByRole('navigation', { name: L('Barre d’activité', 'Activity bar') }).getByRole('button', { name: L('Rigs OpenRig', 'OpenRig rigs') }).click();
    await page.getByRole('navigation', { name: L('Sections d’OpenRig', 'OpenRig sections') }).getByRole('button', { name: /^Missions/ }).click();
    const shown = page.locator('.orb .kc').filter({ hasText: TITLE });
    await expect(shown).toContainText('GitHub #43');
    // Without its side bar, the four columns fit.
    await page.keyboard.press('Control+b');
    await page.mouse.move(0, 0);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${VIDEO}desktop-issues.png` });
  });
});
