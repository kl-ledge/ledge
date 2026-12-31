import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { ClientMessage, DaemonInfo, PackEntry, PackProblem } from '@ledge/protocol';
import { resetPacksForTests } from '../src/packs/store';
import { boot, closeDaemons, TWO_PROJECTS, type MockDaemon } from './helpers';

/* Packs, step 3 « Partage » (docs/mockups/ledge-packs-share.md and its complements for dev-front): « Share to the gallery… » for a pack
   made here, Ledge's check, the rules and the CC BY 4.0 licence to agree to, the .zip written and the gallery's prefilled request,
   and what a refusal or no answer shows. */

const DAEMON = { version: '0.95.0', install: 'npm', systemd: true, packs: true, packsFile: true, packsGallery: true, packsShare: true } as DaemonInfo;
const MANIFEST = { ledgePack: 1, name: 'Bunnies', palette: { dark: { base: '#203018', coral: '#f0a050' }, light: { base: '#eef6e8', coral: '#b06020' } }, mascots: { claude: { rest: 'bunny.png' } } } as const;
const MINE: PackEntry = { ok: true, id: 'bunnies', manifest: MANIFEST };

/** How the daemon answers `packs.share`: with its check, as written, refused, from the gallery, or not at all. */
type Share = 'ok' | 'silent' | 'gallery' | PackProblem[] | { check: 'ok' | PackProblem[]; write: 'ok' | 'silent' | PackProblem[] };

beforeEach(() => {
  localStorage.clear(); resetPacksForTests();
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:http://localhost/${n++}`);
  URL.revokeObjectURL = vi.fn();
  window.open = vi.fn() as typeof window.open;
  (window as unknown as { __ledgeOpenFolder?: (p: string) => string | null }).__ledgeOpenFolder = vi.fn(() => null);
});
afterEach(async () => { cleanup(); await closeDaemons(); resetPacksForTests(); });

async function withShare(list: PackEntry[], share: Share = 'ok', daemon: DaemonInfo = DAEMON) {
  const env = await boot({ projects: TWO_PROJECTS });
  answer(env.d, list, share);
  env.d.extras.daemon = daemon;
  await env.d.dropClients();
  await env.user.keyboard('{Control>},{/Control}');
  await env.user.click(within(await screen.findByRole('navigation', { name: 'Settings sections' })).getByRole('button', { name: /^Appearance/ }));
  await screen.findByRole('radiogroup', { name: 'Pack' }, { timeout: 10_000 });
  return env;
}
function answer(d: MockDaemon, list: PackEntry[], share: Share): void {
  d.onMessage(m => {
    if (m.type === 'packs.list') d.reply({ type: 'packs.listed', rid: m.rid, dir: '/home/me/.ledge/packs', packs: list });
    if (m.type === 'packs.image') d.reply({ type: 'packs.image.result', rid: m.rid, mime: 'image/png', data: 'AAAA' });
    if (m.type === 'packs.gallery') d.reply({ type: 'packs.gallery.result', rid: m.rid, packs: [] });
    if (m.type === 'packs.share') {
      const how = typeof share === 'object' && !Array.isArray(share) ? (m.check ? share.check : share.write) : share;
      if (how === 'silent') return;
      if (how === 'gallery') { d.reply({ type: 'packs.shared', rid: m.rid, pack: m.pack, gallery: true }); return; }
      if (Array.isArray(how)) { d.reply({ type: 'packs.shared', rid: m.rid, pack: m.pack, problems: how }); return; }
      d.reply({ type: 'packs.shared', rid: m.rid, pack: m.pack, images: 45, bytes: 812_000,
        ...(m.check ? {} : { file: 'bunnies-2.zip', path: '/home/me/Downloads/bunnies-2.zip' }) });
    }
  });
}
const sent = (d: MockDaemon, type: string) => d.received.filter((m: ClientMessage) => m.type === type) as (ClientMessage & Record<string, unknown>)[];
async function menuOf(user: Awaited<ReturnType<typeof withShare>>['user'], name: string) {
  await user.click(await screen.findByRole('button', { name: `Actions for the pack ${name}` }, { timeout: 10_000 }));
  return screen.findByRole('menu', { name: `Actions for the pack ${name}` });
}
async function shareWindow(user: Awaited<ReturnType<typeof withShare>>['user']) {
  await user.click(within(await menuOf(user, 'Bunnies')).getByRole('menuitem', { name: 'Share to the gallery…' }));
  return screen.findByRole('dialog', { name: 'Share “Bunnies” to the gallery' });
}

it('shares a pack made here: checked, the rules agreed to, the .zip written and the prefilled request opened in Ledge’s language', async () => {
  const { d, user } = await withShare([MINE]);
  const box = await shareWindow(user);
  expect(await within(box).findByText('45 images, 0.8 MB in all', {}, { timeout: 10_000 })).toBeVisible();
  expect(within(box).getByText('Colours for the dark and the light theme')).toBeVisible();
  expect(sent(d, 'packs.share')[0]).toMatchObject({ pack: 'bunnies', check: true });
  expect(within(box).getByText('Ledge creates bunnies.zip in Downloads.')).toBeVisible();
  const go = within(box).getByRole('button', { name: 'Create the .zip and open GitHub' });
  expect(go).toBeDisabled();
  await user.click(within(box).getByRole('checkbox', { name: 'My pack follows these rules, and I share it under CC BY 4.0' }));
  await user.click(go);
  const done = await screen.findByRole('dialog', { name: 'One more step, on GitHub' }, { timeout: 10_000 });
  expect(sent(d, 'packs.share')[1]).not.toHaveProperty('check');
  expect(within(done).getByText('bunnies-2.zip is in Downloads.')).toBeVisible();
  expect(within(done).getByText('Drag bunnies-2.zip into the request, then click “Create”.')).toBeVisible();
  const url = new URL(vi.mocked(window.open).mock.calls[0]![0] as string);
  expect(`${url.origin}${url.pathname}`).toBe('https://github.com/kl-ledge/ledge-packs/issues/new');
  expect(url.searchParams.get('template')).toBe('pack.yml');
  expect(url.searchParams.get('title')).toBe('New pack: Bunnies');
  expect(url.searchParams.has('body')).toBe(false);
  expect(url.searchParams.has('about')).toBe(false);
  const text = url.searchParams.get('pack')!;
  expect(text).toMatch(/^Pack: Bunnies \(folder bunnies, 45 pictures, 0\.8 MB, dark and light\)\nChecked by Ledge 0\.95\.0 on \d{4}-\d{2}-\d{2}\.\n\n/);
  expect(text).toContain('(CC BY 4.0, https://creativecommons.org/licenses/by/4.0/)');
  expect(text.endsWith('Drop bunnies-2.zip below, then click “Create”.')).toBe(true);
  await user.click(within(done).getByRole('button', { name: 'Show the file' }));
  expect((window as unknown as { __ledgeOpenFolder: ReturnType<typeof vi.fn> }).__ledgeOpenFolder).toHaveBeenCalledWith('/home/me/Downloads');
  await user.click(within(done).getByRole('button', { name: 'Open the request again' }));
  expect(vi.mocked(window.open).mock.calls[1]![0]).toBe(url.toString());
}, 20_000);

it('no « Share » for a pack from the gallery, installed from it or received as a .zip of one', async () => {
  const fromGallery: PackEntry = { ok: true, id: 'sea', manifest: { ...MANIFEST, name: 'Sea' }, from: 'gallery', gallery: 'sea', version: 1 };
  const received: PackEntry = { ok: true, id: 'reef', manifest: { ...MANIFEST, name: 'Reef', author: '@mila-r', license: 'CC-BY-4.0' }, from: 'zip' };
  const { user } = await withShare([MINE, fromGallery, received]);
  expect(within(await menuOf(user, 'Bunnies')).getAllByRole('menuitem').map(i => i.textContent)).toContain('Share to the gallery…');
  await user.keyboard('{Escape}');
  for (const name of ['Sea', 'Reef']) {
    expect(within(await menuOf(user, name)).getAllByRole('menuitem').map(i => i.textContent)).not.toContain('Share to the gallery…');
    await user.keyboard('{Escape}');
  }
}, 20_000);

it('a daemon that cannot share keeps the menu of the gallery step: no « Share »', async () => {
  const { user } = await withShare([MINE], 'ok', { ...DAEMON, packsShare: undefined });
  expect(within(await menuOf(user, 'Bunnies')).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Export as .zip', 'Remove…']);
}, 20_000);

it('a pack the gallery cannot take: every reason, the plural sentence, the guide, nothing written', async () => {
  const { d, user } = await withShare([MINE], [{ reason: 'missing_image', where: 'bunny.png' }, { reason: 'image_too_wide', where: 'meadow.png' }, { reason: 'image_too_wide', where: 'mascots.claude.moving' }]);
  await user.click(within(await menuOf(user, 'Bunnies')).getByRole('menuitem', { name: 'Share to the gallery…' }));
  const box = await screen.findByRole('dialog', { name: '“Bunnies” cannot be shared' }, { timeout: 10_000 });
  expect(within(box).getByText('Fix these first; a pack must be readable to enter the gallery:')).toBeVisible();
  expect(within(box).getAllByRole('listitem').slice(1).map(li => /\S+ is too big: \d+/.exec(li.textContent)?.[0])).toEqual(['meadow.png is too big: 4096', 'mascots.claude.moving is too big: 1024']);
  expect(within(box).getByRole('button', { name: 'The packs guide' })).toBeVisible();
  expect(sent(d, 'packs.share').every(m => m.check === true)).toBe(true);
  expect(window.open).not.toHaveBeenCalled();
}, 20_000);

it('a pack the daemon says comes from the gallery: its own sentence, no guide', async () => {
  const { user } = await withShare([MINE], 'gallery');
  await user.click(within(await menuOf(user, 'Bunnies')).getByRole('menuitem', { name: 'Share to the gallery…' }));
  const box = await screen.findByRole('dialog', { name: '“Bunnies” cannot be shared' }, { timeout: 10_000 });
  expect(within(box).getByText('This pack already comes from the gallery: only its author can share it there.')).toBeVisible();
  expect(within(box).queryByRole('button', { name: 'The packs guide' })).toBeNull();
}, 20_000);

it('refused at the last moment: the window turns to « cannot be shared » with the reason, no request opened', async () => {
  const { user } = await withShare([MINE], { check: 'ok', write: [{ reason: 'missing_image', where: 'bunny.png' }] });
  const box = await shareWindow(user);
  await within(box).findByText('45 images, 0.8 MB in all', {}, { timeout: 10_000 });
  await user.click(within(box).getByRole('checkbox'));
  await user.click(within(box).getByRole('button', { name: 'Create the .zip and open GitHub' }));
  const refused = await screen.findByRole('dialog', { name: '“Bunnies” cannot be shared' }, { timeout: 10_000 });
  expect(within(refused).getByText('Fix this first; a pack must be readable to enter the gallery:')).toBeVisible();
  expect(window.open).not.toHaveBeenCalled();
}, 20_000);

it('checking, then no answer to the share: a red line, the window stays, its button back', async () => {
  const { user } = await withShare([MINE], { check: 'ok', write: 'silent' });
  const box = await shareWindow(user);
  await within(box).findByText('45 images, 0.8 MB in all', {}, { timeout: 10_000 });
  await user.click(within(box).getByRole('checkbox'));
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const go = within(box).getByRole('button', { name: 'Create the .zip and open GitHub' });
    await user.click(go);
    await waitFor(() => expect(go).toBeDisabled());
    await vi.advanceTimersByTimeAsync(20_500);
    expect(await within(box).findByRole('alert')).toHaveTextContent('Ledge did not answer. Try again.');
    expect(go).toBeEnabled();
    expect(window.open).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
}, 20_000);

it('while Ledge checks the pack: « Checking… », the button greyed', async () => {
  const { user } = await withShare([MINE], 'silent');
  const box = await shareWindow(user);
  expect(within(box).getByText('Checking…')).toBeVisible();
  await user.click(within(box).getByRole('checkbox'));
  expect(within(box).getByRole('button', { name: 'Create the .zip and open GitHub' })).toBeDisabled();
}, 20_000);
