import type { Locator, Page } from '@playwright/test';
import type { Task, ThreadItem } from '@ledge/protocol';
import { test, expect } from './fixtures';
import { fakeDaemon, session } from './daemon';
import { at } from './thread';

// docs/mockups/requests-in-chat: what an agent puts to the user, answered above the message field of its chat. Every name and
// text is invented. Captures in e2e/.results/requests/ (or LEDGE_SHOTS=<dir>).
test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
test.setTimeout(90_000);
const OUT = process.env.LEDGE_SHOTS ?? 'e2e/.results/requests';

const ask = (id: string, s: number, extra: Partial<Task>): Task => ({ id, title: id, giver: 'otto', giverName: 'Otto', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: at(s), updatedAt: at(s), log: [], ...extra });
const QUESTION = ask('t0000q1', -300, {
  title: 'Le test des marées échoue une fois sur dix : que faire ?',
  text: 'Il compare l’heure du PC avec celle du port, et se trompe quand la minute change. Options : 1) relancer le test quand il échoue ; 2) figer l’heure dans le test, environ dix lignes à changer dans tide-clock.test.ts ; 3) retirer le test. Ma recommandation : 2. Relancer cacherait un vrai défaut le jour où il y en aura un.'
});
const FREE = ask('t0000f1', -200, { title: 'Dans quel dossier ranger les photos du phare ?', text: 'Je n’ai trouvé aucune règle dans le projet. Les photos attendent dans un dossier provisoire.' });
const NOTE = ask('t0000n1', -150, { title: 'note', brain: { kind: 'add', note: 'atelier', fact: 'La balise garde ses relevés 30 jours, puis les efface.', source: 'lu dans sa notice' } } as Partial<Task>);
const REPORT = ask('t0000r1', -100, { title: 'rapport', report: { kind: 'bug', title: 'La liste des balises remonte toute seule', detail: 'Après une mise à jour, la liste revient en haut alors qu’on lisait le bas.' } } as Partial<Task>);
const LONG = ask('t0000l1', -90, { title: 'Un très long choix ?', text: Array.from({ length: 8 }, (_, i) => `- ${i + 1} ${'Une longue option qui explique ce qu’elle change, ce qu’elle coûte et pourquoi. '.repeat(3)}/un/chemin/sans/aucune/espace/${'x'.repeat(80)}`).join('\n') });
const WORDS = 'Une phrase qui explique longuement ce qui a été vu, où et comment. '.repeat(14);
const LONG_NOTE = ask('t0000n2', -90, { title: 'note', brain: { kind: 'add', note: 'atelier', fact: WORDS.slice(0, 480), source: 'lu dans sa notice' } } as Partial<Task>);
const LONG_REPORT = ask('t0000r2', -90, { title: 'rapport', report: { kind: 'bug', title: 'La liste des balises remonte toute seule', detail: WORDS } } as Partial<Task>);
const THREAD: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: at(-600), turn: 1, text: 'Remets l’horloge des marées d’aplomb.' },
  { kind: 'reply', id: 'r1', at: at(-310), turn: 1, text: 'L’horloge est réparée. Il me faut ton accord avant de continuer.' }
];
const WORKSPACE = { version: 1, windows: ['main'], focus: 'g1', next: 2, groups: [{ id: 'g1', window: 'main', tabs: [{ kind: 'atelier', ref: 'main' }, { kind: 'session', ref: 'local:otto' }], active: 1, link: null }] };

type Lang = 'fr' | 'en'; type Theme = 'dark' | 'light';
async function boot(page: Page, theme: Theme, lang: Lang, tasks: Task[], active = 1) {
  const w = { ...WORKSPACE, groups: [{ ...WORKSPACE.groups[0]!, active }] };
  await page.addInitScript(([t, l, ws]) => { try {
    localStorage.setItem('desktop.lang', l!); localStorage.setItem('desktop.theme', t!); localStorage.setItem('ledge.ide.workspace', ws!);
  } catch { /* ignore */ } }, [theme, lang, JSON.stringify(JSON.stringify(w))]);
  const one = (id: string, name: string, tool: 'claude' | 'codex') => session(id, { name, tool, project: 'ledge', cwd: '/w/ledge', state: 'idle' });
  const d = await fakeDaemon(page, [one('otto', 'Otto', 'claude'), one('nova', 'Nova', 'codex')], { threads: { otto: THREAD }, tasks, daemon: { version: '0.99.0', install: 'npm', systemd: true },
    report: { items: [{ key: 'ledge', value: 'Ledge 0.99.0' }, { key: 'tool', value: 'Claude Code 2.1 · Otto' }], created: { ok: true, number: 14 } } });
  await page.goto('/');
  await expect(page.locator('.ide')).toBeVisible({ timeout: 45_000 });
  if (active === 1) await expect(page.locator('.cw-turn').first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  return d;
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` });
/** The card's words from their first line, and whether they fade where some are out of sight, above and under. */
const words = (chat: Locator) => chat.locator('.rq-body').evaluate(b => {
  const s = getComputedStyle(b), h = b.querySelector('h2')!.getBoundingClientRect(), top = b.getBoundingClientRect().top;
  return { start: b.scrollTop === 0 && h.top >= top, more: b.scrollHeight > b.clientHeight + 1, over: parseFloat(s.getPropertyValue('--rq-over')) > 0, under: parseFloat(s.getPropertyValue('--rq-under')) > 0, mask: s.maskImage !== 'none' };
});
/** Nothing in it is wider than its box, but for the 4 px kept for the focus rings: a long word wraps, no button leaves the card. */
const fits = async (el: Locator) => expect(await el.evaluate(root => [root, ...root.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 4 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).textOverflow !== 'ellipsis' && !e.closest('svg') && e.clientWidth > 1).map(e => e.className || e.tagName))).toEqual([]);

/** Every button of the card whole in its chat, on top, without scrolling; the field too; the last choice focused shows above the buttons. */
async function reachable(page: Page, chat: Locator) {
  const whole = (el: Locator) => el.evaluate(b => {
    const r = b.getBoundingClientRect(), on = (x: number, y: number) => b.contains(document.elementFromPoint(x, y)) || b.contains(document.elementFromPoint(x, y)?.closest('label') ?? null);
    return on(r.x + r.width / 2, r.y + 2) && on(r.x + r.width / 2, r.bottom - 2);
  });
  for (const b of await chat.locator('.rq-acts button').all()) await expect.poll(() => whole(b)).toBe(true);
  await expect(chat.locator('.session-reply form textarea')).toBeInViewport({ ratio: 1 });
  const last = chat.locator('.rq-option input').last();
  if (await last.count() === 0) return;
  await chat.locator('.rq-option input').first().focus();
  await page.keyboard.press('ArrowUp');
  await expect(last).toBeFocused();
  const [option, acts, card] = await Promise.all([last.locator('..').boundingBox(), chat.locator('.rq-acts').boundingBox(), chat.locator('.rq-card').boundingBox()]);
  const dot = (await last.boundingBox())!;
  expect(dot.y + dot.height).toBeLessThanOrEqual(acts!.y);
  expect(dot.y).toBeGreaterThan(card!.y);
  if (option!.height < acts!.y - card!.y - 60) expect(option!.y + option!.height).toBeLessThanOrEqual(acts!.y);
}

for (const theme of ['dark', 'light'] as const) for (const lang of ['fr', 'en'] as const) {
  const fr = lang === 'fr';
  test(`a question: chosen by the keyboard, sent, kept in the thread (${theme}, ${lang})`, async ({ page }) => {
    const d = await boot(page, theme, lang, [QUESTION]);
    const card = page.getByRole('region', { name: fr ? 'Otto te pose une question' : 'Otto asks you a question' });
    await expect(card.getByRole('radio')).toHaveCount(3);
    await expect(page.locator('.st-row.sel')).toContainText(fr ? 't’attend' : 'waits for you');
    await fits(card);
    await shot(page, `question-${theme}-${lang}`);
    await card.getByRole('radio').first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(card.getByRole('radio').nth(1)).toBeChecked();
    await shot(page, `question-choisie-${theme}-${lang}`);
    await page.keyboard.press('Enter');
    await expect.poll(() => d.received.find(m => m.type === 'action.run')).toMatchObject({ action: 'task.answer', args: { task: QUESTION.id, answer: 'figer l’heure dans le test, environ dix lignes à changer dans tide-clock.test.ts' } });
    d.push({ type: 'task.updated', task: { ...QUESTION, state: 'done', result: 'figer l’heure dans le test, environ dix lignes à changer dans tide-clock.test.ts', updatedAt: at(0) } });
    await expect(card).toHaveCount(0);
    await expect(page.locator('.cw .cc-card')).toContainText(fr ? 'Tu as répondu' : 'You answered');
    // After what the agent had said, not before.
    expect((await page.locator('.cw .cc-card').boundingBox())!.y).toBeGreaterThan((await page.getByText('Il me faut ton accord').boundingBox())!.y);
    await expect(page.locator('.st-row.sel')).not.toContainText(fr ? 't’attend' : 'waits for you');
    await shot(page, `repondu-${theme}-${lang}`);
  });

  test(`a free question, « Later », a note and a report (${theme}, ${lang})`, async ({ page }) => {
    const d = await boot(page, theme, lang, [FREE]);
    const field = page.getByRole('textbox', { name: fr ? 'Ta réponse à Otto' : 'Your answer to Otto' });
    await expect(field).toBeVisible();
    await shot(page, `libre-${theme}-${lang}`);
    await field.fill(fr ? 'Dans photos/phare.' : 'In photos/phare.');
    await expect(page.getByRole('button', { name: fr ? 'Répondre' : 'Answer', exact: true })).toHaveCSS('opacity', '1');
    await shot(page, `libre-ecrite-${theme}-${lang}`);
    await field.fill('');
    d.push({ type: 'task.updated', task: NOTE });
    d.push({ type: 'task.updated', task: REPORT });
    await expect(page.locator('.rq-of')).toHaveText(fr ? '1 sur 3' : '1 of 3');
    const later = page.getByRole('button', { name: fr ? 'Plus tard' : 'Later' });
    await later.click();
    await expect(page.getByRole('region', { name: fr ? 'Otto propose une note' : 'Otto suggests a note' })).toBeVisible();
    await shot(page, `note-${theme}-${lang}`);
    await later.click();
    const report = page.getByRole('region', { name: fr ? 'Otto signale un problème de Ledge' : 'Otto reports a problem in Ledge' });
    await expect(report).toBeVisible();
    await fits(report);
    await shot(page, `rapport-${theme}-${lang}`);
    await later.click();
    await expect(page.locator('.rq-line')).toHaveCount(3);
    await expect(page.locator('.rq-card')).toHaveCount(0);
    // The app takes the border off every button: a folded request keeps its own.
    await expect(page.locator('.rq-line').first()).toHaveCSS('border-top-width', '1px');
    await shot(page, `pliees-${theme}-${lang}`);
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`a narrow chat and a very long question: nothing overflows, the thread and the field stay reachable (${theme})`, async ({ page }) => {
    await boot(page, theme, 'fr', [LONG, { ...QUESTION, at: at(-80) }]);
    for (const [width, height] of [[1280, 640], [620, 760]] as const) {
      await page.setViewportSize({ width, height });
      const card = page.locator('.rq-card');
      await expect(card).toBeVisible();
      await fits(card);
      const main = (await page.locator('.session-main').boundingBox())!, field = (await page.locator('.session-reply form textarea').boundingBox())!;
      expect(field.y + field.height).toBeLessThanOrEqual(main.y + main.height + 1);
      expect((await page.locator('.session-thread').boundingBox())!.height).toBeGreaterThan(40);
      await card.getByRole('button', { name: 'Envoyer ce choix' }).scrollIntoViewIfNeeded();
      await expect(page.locator('.session-reply form textarea')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.rq-line, .rq-card').first()).toBeInViewport();
      await shot(page, `longue-${width}-${theme}`);
    }
    await page.getByRole('button', { name: 'Plus tard' }).click();
    await shot(page, `etroit-${theme}`);
  });

  test(`refused, then handled elsewhere: said, and the answer typed is kept (${theme})`, async ({ page }) => {
    const d = await boot(page, theme, 'fr', [FREE]);
    const field = page.locator('.session-reply form textarea');
    await field.fill('Dans photos/phare.');
    await page.getByRole('button', { name: 'Répondre' }).click();
    await expect.poll(() => d.received.some(m => m.type === 'action.run')).toBe(true);
    const run = d.received.find(m => m.type === 'action.run')!;
    d.push({ type: 'action.result', rid: run.rid, action: run.action, reason: 'le disque est plein', code: 'failed' } as never);
    await expect(page.locator('.rq').getByRole('alert')).toContainText('le disque est plein');
    await expect(field).toHaveValue('Dans photos/phare.');
    await shot(page, `refusee-${theme}`);
    d.push({ type: 'task.updated', task: { ...FREE, state: 'done', result: 'ailleurs', updatedAt: at(0) } });
    await expect(page.getByRole('region', { name: 'Déjà traitée ailleurs' })).toBeVisible();
    await expect(field).toHaveValue('Dans photos/phare.');
    await shot(page, `ailleurs-${theme}`);
    // It can be read there, not sent; closing the card leaves it to the ordinary message.
    await expect(page.getByRole('button', { name: 'Répondre', exact: true })).toBeDisabled();
    await page.locator('.rq').getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(page.locator('.rq')).toHaveCount(0);
    await expect(field).toHaveValue('Dans photos/phare.');
    await expect(field).toHaveAccessibleName('Répondre à l’agent');
  });

  test(`two requests: the one clicked opens, each with its own text (${theme})`, async ({ page }) => {
    await boot(page, theme, 'fr', [QUESTION, FREE]);
    const field = page.locator('.session-reply form textarea'), later = page.getByRole('button', { name: 'Plus tard' }), lines = page.locator('.rq-line');
    await later.click();
    await field.fill('Dans photos/phare.');
    await lines.first().click();
    await expect(page.getByRole('region', { name: 'Otto te pose une question' })).toBeVisible();
    await expect(lines).toHaveCount(1);
    await expect(field).toHaveValue('');
    await shot(page, `deux-${theme}`);
    await lines.first().click();
    await expect(page.locator('.rq-card')).toHaveAttribute('data-request', FREE.id);
    await expect(field).toHaveValue('Dans photos/phare.');
    await expect(page.locator('form').getByRole('button', { name: 'Répondre', exact: true })).toBeEnabled();
    await shot(page, `deux-autre-${theme}`);
  });

  test(`the Atelier's small chat has it too (${theme})`, async ({ page }) => {
    const d = await boot(page, theme, 'fr', [QUESTION, { ...FREE, at: at(-60) }], 0);
    const otto = page.locator('.ide-atelier button[data-agent="local:otto"]').first(), waits = page.locator('.board-count.is-wait');
    await expect(otto).toHaveAccessibleName('Otto, T’attend');
    await expect(waits).toHaveAccessibleName('1 vous attend');
    await shot(page, `atelier-tableau-${theme}`);
    await otto.click();
    const popup = page.locator('.board-popup');
    await expect(popup.locator('.rq-card')).toBeVisible();
    await fits(popup.locator('.rq-card'));
    expect(await words(popup)).toEqual({ start: true, more: true, over: false, under: true, mask: true });
    await shot(page, `atelier-${theme}`);
    await reachable(page, popup);
    expect(await words(popup)).toMatchObject({ start: false, over: true, under: false });
    // Another question, then this one again: each from its first line, wherever the other was scrolled to.
    await popup.getByRole('button', { name: 'Plus tard' }).click();
    await expect(popup.getByRole('heading', { name: FREE.title })).toBeInViewport({ ratio: 1 });
    await popup.locator('.rq-line').first().focus();
    await page.keyboard.press('Enter');
    await expect(popup.getByRole('heading', { name: QUESTION.title })).toBeInViewport({ ratio: 1 });
    expect(await words(popup)).toMatchObject({ start: true, under: true });
    // A focus that is not the keyboard's, and a click on a choice half in view, leave the words where they are.
    await popup.locator('.rq-option input').first().evaluate(el => el.focus());
    expect(await words(popup)).toMatchObject({ start: true });
    const cut = await popup.locator('.rq-body').evaluate(b => { const end = b.getBoundingClientRect().bottom, o = [...b.querySelectorAll('.rq-option')].find(e => e.getBoundingClientRect().bottom > end)?.getBoundingClientRect(); return o && o.top < end - 4 ? { x: o.x + o.width / 2, y: (o.top + end) / 2 } : null; });
    expect(cut).not.toBeNull();
    await page.mouse.click(cut!.x, cut!.y);
    await expect(popup.locator('.rq-option.on')).toHaveCount(1);
    expect(await words(popup)).toMatchObject({ start: true });
    for (const t of [QUESTION, FREE]) d.push({ type: 'task.updated', task: { ...t, state: 'done', result: 'oui', updatedAt: at(0) } });
    await expect(waits).toHaveAccessibleName('0 vous attend');
    await expect(otto).toHaveAccessibleName(/^Otto, Disponible/);
  });

  for (const [name, task] of [['question', LONG], ['note', LONG_NOTE], ['rapport', LONG_REPORT]] as const) {
    test(`the buttons stay in view, whatever the height: the words above them scroll (${name}, ${theme})`, async ({ page }) => {
      await boot(page, theme, 'fr', [task, { ...QUESTION, id: 't0000z1', at: at(-80) }]);
      for (const [width, height] of [[1280, 560], [620, 560], [1280, 440]] as const) {
        await page.setViewportSize({ width, height });
        await expect(page.locator('.rq-card')).toBeVisible();
        const seen = await words(page.locator('.session-main'));
        expect(seen.more).toBe(seen.over || seen.under);
        await reachable(page, page.locator('.session-main'));
        await shot(page, `boutons-${name}-${width}x${height}-${theme}`);
      }
    });
  }
}
