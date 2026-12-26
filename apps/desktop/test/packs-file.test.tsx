import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ClientMessage, DaemonInfo, PackEntry, PackProblem } from '@ledge/protocol';
import { wornPack } from '@ledge/ui/pack';
import { resetPacksForTests } from '../src/packs/store';
import { boot, closeDaemons, TWO_PROJECTS, type MockDaemon } from './helpers';

/* Packs, step 1 « Fichier » (docs/mockups/ledge-packs-share.md): a .zip installed, a pack exported and removed, from Settings ›
   Appearance › Pack, on a daemon that says `packsFile`. */

const DAEMON = { version: '0.95.0', install: 'npm', systemd: true, packs: true, packsFile: true } as DaemonInfo;
const BUNNIES = { ledgePack: 1, name: 'Bunnies', palette: { dark: { base: '#203018', coral: '#f0a050' }, light: { base: '#eef6e8', coral: '#b06020' } }, mascots: { claude: { rest: 'bunny.png' } }, atelier: { floor: 'meadow.png' } } as const;
const OCEAN: PackEntry = { ok: true, id: 'ocean', manifest: { ledgePack: 1, name: 'Ocean', palette: { dark: { base: '#14222e', coral: '#4fc3d9' } } } };
const RECEIVED: PackEntry = { ok: true, id: 'bunnies', manifest: BUNNIES, from: 'zip' };

/** What the daemon answers a .zip: its problems, or how it stands against an installed pack. */
interface Script { problems?: PackProblem[]; noManifest?: boolean; same?: 'none' | 'different' | 'identical'; install?: 'ok' | PackProblem | 'silent'; export?: 'ok' | PackProblem; remove?: 'ok' | PackProblem }

beforeEach(() => {
  localStorage.clear(); resetPacksForTests();
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:http://localhost/${n++}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => { cleanup(); await closeDaemons(); resetPacksForTests(); });

async function withPacks(list: PackEntry[], script: Script = {}, daemon: DaemonInfo = DAEMON) {
  const env = await boot({ projects: TWO_PROJECTS });
  const packs = { list };
  answer(env.d, packs, script);
  env.d.extras.daemon = daemon;
  await env.d.dropClients();
  await env.user.keyboard('{Control>},{/Control}');
  await env.user.click(within(await screen.findByRole('navigation', { name: 'Settings sections' })).getByRole('button', { name: /^Appearance/ }));
  await screen.findByRole('radiogroup', { name: 'Pack' }, { timeout: 10_000 });
  return { ...env, packs };
}
function answer(d: MockDaemon, packs: { list: PackEntry[] }, s: Script): void {
  d.onMessage(m => {
    if (m.type === 'packs.list') d.reply({ type: 'packs.listed', rid: m.rid, dir: '/home/me/.ledge/packs', packs: packs.list });
    if (m.type === 'packs.image') d.reply({ type: 'packs.image.result', rid: m.rid, mime: 'image/png', data: 'AAAA' });
    if (m.type === 'packs.upload') d.reply({ type: 'packs.uploaded', rid: m.rid, upload: m.upload, part: m.part });
    if (m.type === 'packs.inspect') d.reply({ type: 'packs.inspected', rid: m.rid, upload: m.upload, problems: s.problems ?? [],
      ...(s.problems?.length || s.noManifest ? {} : { id: 'bunnies', manifest: BUNNIES, images: 45, bytes: 812_000, same: s.same ?? 'none', keep: 'bunnies-2' }) });
    if (m.type === 'packs.install') {
      const r = s.install ?? 'ok';
      if (r === 'silent') return;
      if (r === 'ok') { packs.list = [...packs.list.filter(p => p.id !== 'bunnies'), RECEIVED]; d.reply({ type: 'packs.installed', rid: m.rid, id: m.as === 'keep' ? 'bunnies-2' : 'bunnies' }); }
      else d.reply({ type: 'packs.installed', rid: m.rid, ...r });
    }
    if (m.type === 'packs.export') { const r = s.export ?? 'ok'; d.reply({ type: 'packs.exported', rid: m.rid, ...(r === 'ok' ? { file: `${m.pack}.zip`, path: `/home/me/Downloads/${m.pack}.zip` } : r) }); }
    if (m.type === 'packs.remove') {
      const r = s.remove ?? 'ok';
      if (r === 'ok') packs.list = packs.list.filter(p => p.id !== m.pack);
      d.reply({ type: 'packs.removed', rid: m.rid, pack: m.pack, ...(r === 'ok' ? {} : { reason: r.reason }) });
    }
  });
}
const sent = (d: MockDaemon, type: string) => d.received.filter((m: ClientMessage) => m.type === type) as (ClientMessage & Record<string, unknown>)[];
/** A .zip of so many bytes; jsdom's File has no `arrayBuffer`, WebView2's has. */
const zip = (name = 'bunnies.zip', bytes = 3_000_000) => {
  const data = new Uint8Array(bytes);
  return Object.assign(new File([data], name, { type: 'application/zip' }), { arrayBuffer: async () => data.buffer });
};
const pick = (file: File) => fireEvent.change(screen.getByLabelText('A pack’s .zip file'), { target: { files: [file] } });
const dialog = (name: string | RegExp) => screen.findByRole('dialog', { name }, { timeout: 10_000 });
const menuOf = async (user: Awaited<ReturnType<typeof withPacks>>['user'], name: string) => {
  await user.click(await screen.findByRole('button', { name: `Actions for the pack ${name}` }));
  return screen.findByRole('menu', { name: `Actions for the pack ${name}` });
};

it('an older daemon keeps the choice, the folder and Refresh, and says why there is nothing else', async () => {
  const { d } = await withPacks([OCEAN], {}, { ...DAEMON, version: '0.89.0', packsFile: undefined });
  expect(await screen.findByText('Ledge on this machine (0.89.0) cannot install, export or share a pack yet. Update it to use them.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Install a \.zip/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Actions for the pack/ })).toBeNull();
  expect(screen.queryByText(/drop a \.zip/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeVisible();
  expect(sent(d, 'packs.upload')).toHaveLength(0);
}, 20_000);

it('a .zip is sent in parts, checked, shown, installed and worn, its card outlined', async () => {
  const { d, user } = await withPacks([OCEAN]);
  expect(screen.getByRole('button', { name: /Install a \.zip/ })).toBeVisible();
  expect(screen.getByText('You can also drop a .zip file on this row.')).toBeVisible();
  pick(zip());
  const box = await dialog('Install this pack?');
  const parts = sent(d, 'packs.upload');
  expect(parts.map(p => p.part)).toEqual([0, 1]);
  expect(new Set(parts.map(p => p.upload)).size).toBe(1);
  expect(sent(d, 'packs.inspect')[0]).toMatchObject({ upload: parts[0]!.upload, file: 'bunnies.zip' });
  expect(within(box).getByText('Bunnies')).toBeVisible();
  expect(within(box).getByText('From bunnies.zip')).toBeVisible();
  expect(within(box).getByText('Dark and light · 45 images · 0.8 MB')).toBeVisible();
  await waitFor(() => expect(sent(d, 'packs.image').some(m => m.upload === parts[0]!.upload && m.pack === 'bunnies')).toBe(true));
  const wear = within(box).getByRole('checkbox', { name: 'Wear it now' });
  expect(wear).toBeChecked();
  await user.click(within(box).getByRole('button', { name: 'Install' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(sent(d, 'packs.install')[0]).toMatchObject({ upload: parts[0]!.upload });
  expect(sent(d, 'packs.install')[0]!.as).toBeUndefined();
  expect(await screen.findByText('Pack Bunnies installed')).toBeVisible();
  await waitFor(() => expect(wornPack()?.id).toBe('bunnies'));
  expect(screen.getByRole('radio', { name: /^Bunnies/ }).closest('.pk-card')).toHaveClass('pk-flash');
}, 20_000);

it('unchecked, the pack is installed and not worn; a .zip dropped on the row is taken too', async () => {
  const { d, user } = await withPacks([OCEAN]);
  const row = screen.getByRole('radiogroup', { name: 'Pack' }).closest('.pk-row')!;
  fireEvent.drop(row, { dataTransfer: { types: ['Files'], files: [zip('dropped.zip', 1000)] } });
  const box = await dialog('Install this pack?');
  expect(within(box).getByText('From dropped.zip')).toBeVisible();
  await user.click(within(box).getByRole('checkbox', { name: 'Wear it now' }));
  await user.click(within(box).getByRole('button', { name: 'Install' }));
  expect(await screen.findByText('Pack Bunnies installed')).toBeVisible();
  expect(sent(d, 'packs.install')).toHaveLength(1);
  expect(wornPack()).toBeNull();
}, 20_000);

it('a refused .zip lists every reason, the file’s name for one that is not a .zip', async () => {
  const { d } = await withPacks([OCEAN], { problems: [{ reason: 'extra_file', where: 'readme.exe' }, { reason: 'image_too_large', where: 'meadow.png' }, { reason: 'not_zip' }] });
  pick(zip('gift.zip', 10));
  const box = await dialog('This pack cannot be installed');
  expect(within(box).getByText('gift.zip was checked and refused:')).toBeVisible();
  expect(within(box).getAllByRole('listitem').map(li => li.textContent)).toEqual([
    'it holds readme.exe, which is neither an image nor pack.json.',
    'the image meadow.png is too large: 2 MB at most.',
    'gift.zip is not a readable .zip file.'
  ]);
  expect(within(box).getByRole('button', { name: 'The packs guide' })).toBeVisible();
  expect(sent(d, 'packs.install')).toHaveLength(0);
}, 20_000);

it('a .zip without a manifest nor problems is refused as unreadable', async () => {
  const { d } = await withPacks([OCEAN], { problems: [], noManifest: true });
  pick(zip('odd.zip', 10));
  const box = await dialog('This pack cannot be installed');
  expect(within(box).getByText('its folder could not be read.')).toBeVisible();
  expect(sent(d, 'packs.install')).toHaveLength(0);
}, 20_000);

it('a .zip too large is refused without being sent', async () => {
  const { d } = await withPacks([OCEAN]);
  pick(zip('huge.zip', 13_000_001));
  const box = await dialog('This pack cannot be installed');
  expect(within(box).getByText('huge.zip is not a readable .zip file.')).toBeVisible();
  expect(sent(d, 'packs.upload')).toHaveLength(0);
}, 20_000);

it('the same name: keep both installs it under the free name', async () => {
  const { d, user } = await withPacks([OCEAN, RECEIVED], { same: 'different' });
  pick(zip());
  const box = await dialog('“Bunnies” is already installed');
  expect(within(box).getByText('The pack you received will be installed as bunnies-2.')).toBeVisible();
  expect(within(box).queryByRole('checkbox')).toBeNull();
  await user.click(within(box).getByRole('button', { name: 'Keep both' }));
  await waitFor(() => expect(sent(d, 'packs.install')[0]).toMatchObject({ as: 'keep' }));
  expect(await screen.findByText('Pack Bunnies installed')).toBeVisible();
}, 20_000);

it('the same pack again: nothing to do, nothing sent', async () => {
  const again = await withPacks([OCEAN, RECEIVED], { same: 'identical' });
  pick(zip());
  const box = await dialog('“Bunnies” is already installed');
  expect(within(box).getByText('This pack is already installed, unchanged. Nothing to do.')).toBeVisible();
  expect(within(box).getAllByRole('button').map(b => b.textContent || b.getAttribute('aria-label'))).toEqual(['Close', 'Close']);
  await again.user.click(within(box).getAllByRole('button', { name: 'Close' })[1]!);
  expect(sent(again.d, 'packs.install')).toHaveLength(0);
}, 20_000);

it('replace sends `replace`; refused at the last moment, the dialog becomes the refusal', async () => {
  const { d, user } = await withPacks([OCEAN, RECEIVED], { same: 'different', install: { reason: 'unreadable' } });
  pick(zip());
  await user.click(within(await dialog('“Bunnies” is already installed')).getByRole('button', { name: 'Replace' }));
  const box = await dialog('This pack cannot be installed');
  expect(within(box).getByText('its folder could not be read.')).toBeVisible();
  expect(sent(d, 'packs.install')[0]).toMatchObject({ as: 'replace' });
}, 20_000);

it('no answer to Install: the dialog stays, its button back, a red line', async () => {
  const { user } = await withPacks([OCEAN], { install: 'silent' });
  pick(zip());
  const box = await dialog('Install this pack?');
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const install = within(box).getByRole('button', { name: 'Install' });
    await user.click(install);
    await waitFor(() => expect(install).toBeDisabled());
    await vi.advanceTimersByTimeAsync(10_500);
    expect(await within(box).findByRole('alert')).toHaveTextContent('Ledge did not answer. Try again.');
    expect(install).toBeEnabled();
  } finally { vi.useRealTimers(); }
}, 20_000);

it('a pack’s menu exports it as a .zip; a card for Ledge’s own look has none', async () => {
  const { d, user } = await withPacks([OCEAN]);
  expect(await screen.findAllByRole('button', { name: /^Actions for the pack/ })).toHaveLength(1);
  const menu = await menuOf(user, 'Ocean');
  expect(within(menu).getAllByRole('menuitem').map(i => i.textContent)).toEqual(['Export as .zip', 'Remove…']);
  await user.click(within(menu).getByRole('menuitem', { name: 'Export as .zip' }));
  expect(await screen.findByText('ocean.zip saved in Downloads')).toBeVisible();
  expect(sent(d, 'packs.export')[0]).toMatchObject({ pack: 'ocean' });
}, 20_000);

it('an export refused says why in a toast', async () => {
  const broken = await withPacks([OCEAN], { export: { reason: 'missing_image', where: 'sea.png' } });
  await broken.user.click(within(await menuOf(broken.user, 'Ocean')).getByRole('menuitem', { name: 'Export as .zip' }));
  expect(await screen.findByText('The pack Ocean could not be exported: the image sea.png is missing.')).toBeVisible();
}, 20_000);

it('removes a pack after asking: export first for one made here, keep the file for one received; worn, Ledge’s look comes back', async () => {
  localStorage.setItem('desktop.pack', 'ocean'); resetPacksForTests();
  const { d, user } = await withPacks([OCEAN, RECEIVED]);
  await waitFor(() => expect(wornPack()?.id).toBe('ocean'));
  await user.click(within(await menuOf(user, 'Ocean')).getByRole('menuitem', { name: 'Remove…' }));
  let box = await dialog('Remove “Ocean”?');
  expect(within(box).getByText(/This pack exists only on this machine/)).toBeVisible();
  expect(within(box).getByText('Ledge goes back to its own look.')).toBeVisible();
  await user.click(within(box).getByRole('button', { name: 'Export first' }));
  expect(await screen.findByText('ocean.zip saved in Downloads')).toBeVisible();
  await user.click(within(box).getByRole('button', { name: 'Remove' }));
  expect(await screen.findByText('Pack Ocean removed')).toBeVisible();
  expect(sent(d, 'packs.remove')[0]).toMatchObject({ pack: 'ocean' });
  await waitFor(() => expect(wornPack()).toBeNull());
  expect(localStorage.getItem('desktop.pack')).toBeNull();
  expect(screen.queryByRole('radio', { name: /^Ocean/ })).toBeNull();

  await user.click(within(await menuOf(user, 'Bunnies')).getByRole('menuitem', { name: 'Remove…' }));
  box = await dialog('Remove “Bunnies”?');
  expect(within(box).getByText(/You received it as a file/)).toBeVisible();
  expect(within(box).queryByRole('button', { name: 'Export first' })).toBeNull();
  expect(within(box).queryByText('Ledge goes back to its own look.')).toBeNull();
}, 30_000);

it('a removal that fails keeps the dialog open with its reason', async () => {
  const { user } = await withPacks([OCEAN], { remove: { reason: 'unreadable' } });
  await user.click(within(await menuOf(user, 'Ocean')).getByRole('menuitem', { name: 'Remove…' }));
  const box = await dialog('Remove “Ocean”?');
  await user.click(within(box).getByRole('button', { name: 'Remove' }));
  expect(await within(box).findByRole('alert')).toHaveTextContent('The pack could not be removed: its folder could not be read.');
  expect(screen.getByRole('radio', { name: /^Ocean/ })).toBeVisible();
}, 20_000);
