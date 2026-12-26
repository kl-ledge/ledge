import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { ClientMessage, DaemonInfo, GalleryPack, PackEntry, PackProblem } from '@ledge/protocol';
import { wornPack } from '@ledge/ui/pack';
import { resetPacksForTests } from '../src/packs/store';
import { boot, closeDaemons, TWO_PROJECTS, type MockDaemon } from './helpers';

/* Packs, step 2 « Galerie » (docs/mockups/ledge-packs-share.md and its answers to dev-front): « Découvrir des packs », a gallery pack
   installed and worn, its page and its report, a newer version in the row and the gallery, and what the daemon's failures show. */

const DAEMON = { version: '0.95.0', install: 'npm', systemd: true, packs: true, packsFile: true, packsGallery: true } as DaemonInfo;
const MANIFEST = { ledgePack: 1, name: 'Bunnies', palette: { dark: { base: '#203018', coral: '#f0a050' }, light: { base: '#eef6e8', coral: '#b06020' } }, mascots: { claude: { rest: 'bunny.png' } }, atelier: { floor: 'meadow.png' } } as const;
const pack = (over: Partial<GalleryPack> = {}): GalleryPack => ({
  id: 'bunnies', name: 'Bunnies', author: '@Kruril', themes: ['dark', 'light'], images: 45, bytes: 812_000, version: 1, ledgePack: 1,
  zip: 'packs/bunnies/bunnies.zip', sha256: 'a'.repeat(64), previews: { dark: 'packs/bunnies/dark.webp', light: 'packs/bunnies/light.webp' },
  license: 'CC-BY-4.0', added: '2026-12-26', about: 'A meadow and its rabbits.', ...over
});
const SEA = pack({ id: 'sea', name: 'Sea', author: '@mila-r', themes: ['dark'], previews: { dark: 'packs/sea/dark.webp' }, added: '2025-12-12', about: undefined });

/** What the daemon answers: the gallery's packs or its error, and how a download goes. */
interface Script { gallery?: GalleryPack[] | 'unreachable'; download?: 'ok' | PackProblem }

beforeEach(() => {
  localStorage.clear(); resetPacksForTests();
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:http://localhost/${n++}`);
  URL.revokeObjectURL = vi.fn();
  window.open = vi.fn() as typeof window.open;
});
afterEach(async () => { cleanup(); await closeDaemons(); resetPacksForTests(); });

async function withGallery(list: PackEntry[], script: Script = {}, daemon: DaemonInfo = DAEMON) {
  const env = await boot({ projects: TWO_PROJECTS });
  const state = { list, script };
  answer(env.d, state);
  env.d.extras.daemon = daemon;
  await env.d.dropClients();
  await env.user.keyboard('{Control>},{/Control}');
  await env.user.click(within(await screen.findByRole('navigation', { name: 'Settings sections' })).getByRole('button', { name: /^Appearance/ }));
  await screen.findByRole('radiogroup', { name: 'Pack' }, { timeout: 10_000 });
  return { ...env, state };
}
function answer(d: MockDaemon, st: { list: PackEntry[]; script: Script }): void {
  d.onMessage(m => {
    const s = st.script;
    if (m.type === 'packs.list') d.reply({ type: 'packs.listed', rid: m.rid, dir: '/home/me/.ledge/packs', packs: st.list });
    if (m.type === 'packs.image' || m.type === 'packs.preview') d.reply({ type: 'packs.image.result', rid: m.rid, mime: 'image/png', data: 'AAAA' });
    if (m.type === 'packs.gallery') d.reply({ type: 'packs.gallery.result', rid: m.rid, ...(s.gallery === 'unreachable' ? { error: 'unreachable' } : { packs: s.gallery ?? [pack(), SEA] }) });
    if (m.type === 'packs.download') {
      const r = s.download ?? 'ok', g = (s.gallery === 'unreachable' ? [] : s.gallery ?? [pack(), SEA]).find(x => x.id === m.pack)!;
      if (r !== 'ok') { d.reply({ type: 'packs.installed', rid: m.rid, ...r }); return; }
      // As the daemon does: an update replaces the folder that holds that gallery pack, whatever its name.
      const at = st.list.find(p => p.ok && p.from === 'gallery' && p.gallery === g.id)?.id ?? g.id;
      st.list = [...st.list.filter(p => p.id !== at), { ok: true, id: at, manifest: { ...MANIFEST, name: g.name }, from: 'gallery', gallery: g.id, version: g.version }];
      d.reply({ type: 'packs.installed', rid: m.rid, id: at });
    }
  });
}
const sent = (d: MockDaemon, type: string) => d.received.filter((m: ClientMessage) => m.type === type) as (ClientMessage & Record<string, unknown>)[];
const gallery = async (user: Awaited<ReturnType<typeof withGallery>>['user']) => {
  await user.click(await screen.findByRole('button', { name: 'Discover packs' }));
  return screen.findByRole('dialog', { name: 'Discover packs' }, { timeout: 10_000 });
};

it('a daemon that knows the .zip but not the gallery keeps the 0.89.0 row: no « Discover packs », no reading of the gallery', async () => {
  const { d } = await withGallery([], {}, { ...DAEMON, version: '0.89.0', packsGallery: undefined });
  expect(await screen.findByRole('button', { name: /Install a \.zip/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Discover packs' })).toBeNull();
  expect(screen.queryByText(/cannot install, export or share/)).toBeNull();
  expect(sent(d, 'packs.gallery')).toHaveLength(0);
}, 20_000);

it('installs a gallery pack in one click and wears it at once, then says it is installed', async () => {
  const { d, user } = await withGallery([]);
  const box = await gallery(user);
  const card = (await within(box).findByText('Bunnies')).closest('.pk-g') as HTMLElement;
  expect(within(card).getByText('by @Kruril')).toBeVisible();
  expect(within(card).getByText('Dark and light · 0.8 MB')).toBeVisible();
  await user.click(within(card).getByRole('button', { name: 'Install' }));
  await within(card).findByText('Installed', {}, { timeout: 10_000 });
  expect(sent(d, 'packs.download').map(m => m.pack)).toEqual(['bunnies']);
  await waitFor(() => expect(wornPack()?.id).toBe('bunnies'), { timeout: 10_000 });
  expect(await screen.findByText('Pack Bunnies installed')).toBeVisible();
}, 20_000);

it('a pack asking for a newer format says so, without a button', async () => {
  const { user } = await withGallery([], { gallery: [pack({ ledgePack: 2 })] });
  const box = await gallery(user);
  const card = (await within(box).findByText('Bunnies')).closest('.pk-g') as HTMLElement;
  expect(within(card).getByText('Needs a newer version of Ledge')).toBeVisible();
  expect(within(card).queryByRole('button', { name: 'Install' })).toBeNull();
}, 20_000);

it('a pack refused by the daemon says why under its card, and the button comes back', async () => {
  const { user } = await withGallery([], { download: { reason: 'download_failed' } });
  const box = await gallery(user);
  const card = (await within(box).findByText('Bunnies')).closest('.pk-g') as HTMLElement;
  await user.click(within(card).getByRole('button', { name: 'Install' }));
  expect(await within(card).findByRole('alert', {}, { timeout: 10_000 })).toHaveTextContent('Bunnies could not be installed: the download was interrupted.');
  expect(within(card).getByRole('button', { name: 'Install' })).toBeEnabled();
  expect(wornPack()).toBeNull();
}, 20_000);

it('an empty gallery and an unreachable one say so; « Try again » reads it again', async () => {
  const { d, user, state } = await withGallery([], { gallery: 'unreachable' });
  const box = await gallery(user);
  expect(await within(box).findByText('The gallery could not be read.', {}, { timeout: 10_000 })).toBeVisible();
  expect(within(box).getByText(/behind a proxy, github\.com and raw\.githubusercontent\.com must be let through\./)).toBeVisible();
  state.script = { gallery: [] };
  await user.click(within(box).getByRole('button', { name: 'Try again' }));
  expect(await within(box).findByText('The gallery is still empty.', {}, { timeout: 10_000 })).toBeVisible();
  expect(sent(d, 'packs.gallery').length).toBeGreaterThanOrEqual(3);
}, 20_000);

it('a pack’s page: its author, date, sentence and licence, and « Report this pack » opens a filled request on GitHub', async () => {
  const { user } = await withGallery([]);
  const box = await gallery(user);
  await user.click(within(box).getByRole('button', { name: 'Sea' }));
  const page = await screen.findByRole('dialog', { name: 'Sea' });
  expect(within(page).getByText('by @mila-r · added on Dec 12, 2025')).toBeVisible();
  expect(within(page).getByRole('button', { name: 'CC BY 4.0' })).toBeVisible();
  expect(within(page).queryByRole('button', { name: 'Light' })).toBeNull();
  await user.click(within(page).getByRole('button', { name: 'Report this pack' }));
  const url = new URL((window.open as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as string);
  expect(url.origin + url.pathname).toBe('https://github.com/kl-ledge/ledge-packs/issues/new');
  expect(url.searchParams.get('title')).toBe('Report: Sea');
  expect(url.searchParams.get('body')).toBe('Pack: Sea (folder sea, version 1)\n\nWhat is wrong:');
  await user.click(within(page).getByRole('button', { name: 'All packs' }));
  expect(await screen.findByRole('dialog', { name: 'Discover packs' })).toBeVisible();
}, 20_000);

it('a newer version of a pack from the gallery: « New version » on its card, « Update » first in its menu, never on its own', async () => {
  const mine: PackEntry = { ok: true, id: 'bunnies', manifest: MANIFEST, from: 'gallery', gallery: 'bunnies', version: 1 };
  const { d, user } = await withGallery([mine], { gallery: [pack({ version: 2 })] });
  expect(await screen.findByText('New version', {}, { timeout: 10_000 })).toBeVisible();
  expect(sent(d, 'packs.download')).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Actions for the pack Bunnies' }));
  const menu = await screen.findByRole('menu', { name: 'Actions for the pack Bunnies' });
  expect(within(menu).getAllByRole('menuitem')[0]).toHaveTextContent('Update');
  await user.click(within(menu).getByRole('menuitem', { name: 'Update' }));
  expect(await screen.findByText('Pack Bunnies updated', {}, { timeout: 10_000 })).toBeVisible();
  expect(sent(d, 'packs.download').map(m => m.pack)).toEqual(['bunnies']);
  await waitFor(() => expect(screen.queryByText('New version')).toBeNull());
  expect(wornPack()).toBeNull();
}, 20_000);

it('removing a pack from the gallery says it can be installed again, without « Export first »', async () => {
  const mine: PackEntry = { ok: true, id: 'bunnies', manifest: MANIFEST, from: 'gallery', gallery: 'bunnies', version: 1 };
  const { user } = await withGallery([mine]);
  await user.click(await screen.findByRole('button', { name: 'Actions for the pack Bunnies' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Remove…' }));
  const box = await screen.findByRole('dialog', { name: 'Remove “Bunnies”?' });
  expect(within(box).getByText('Its folder is deleted from ~/.ledge/packs. It comes from the gallery: you can install it again.')).toBeVisible();
  expect(within(box).queryByRole('button', { name: /Export first/ })).toBeNull();
}, 20_000);

it('a gallery pack in another folder beside a pack of this machine of the same name is tied by the gallery’s id, not the folder', async () => {
  const here: PackEntry = { ok: true, id: 'bunnies', manifest: { ...MANIFEST, name: 'My bunnies' } };
  const theirs: PackEntry = { ok: true, id: 'bunnies-2', manifest: MANIFEST, from: 'gallery', gallery: 'bunnies', version: 1 };
  const { d, user } = await withGallery([here, theirs], { gallery: [pack({ version: 2 })] });
  expect(await screen.findByText('New version', {}, { timeout: 10_000 })).toBeVisible();
  expect(screen.getByText('New version').closest('.pk-card')).toHaveTextContent('Bunnies');
  expect(screen.getByText('My bunnies').closest('.pk-card')).not.toHaveTextContent('New version');
  const box = await gallery(user);
  const card = (await within(box).findByText('Bunnies')).closest('.pk-g') as HTMLElement;
  await user.click(within(card).getByRole('button', { name: 'Update' }));
  expect(await screen.findByText('Pack Bunnies updated', {}, { timeout: 10_000 })).toBeVisible();
  expect(sent(d, 'packs.download').map(m => m.pack)).toEqual(['bunnies']);
  await waitFor(() => expect(screen.queryByText('New version')).toBeNull());
  expect(screen.getByText('My bunnies')).toBeVisible();
}, 20_000);
