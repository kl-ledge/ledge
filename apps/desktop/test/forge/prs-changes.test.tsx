// The files of a request (docs/mockups/mr-pr/index.html, « Modifications »; docs/superpowers/specs/2026-12-31-mr-pr-design.md, §5).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { FleetPullRequest } from '@ledge/fleet';
import { patchPrint, type PrDetail, type PrFile } from '@ledge/protocol';
import { LangProvider } from '../../src/i18n/lang';
import { BIG_LINES, PrChanges, type PrChangesProps } from '../../src/forge/PrChanges';
import type { TalkContext } from '../../src/forge/PrThreadTab';

const NOW = Date.parse('2026-12-31T12:00:00.000Z'), AT = '2026-12-31T11:00:00.000Z';
const PR: FleetPullRequest = { id: 'gitlab.example/shop#7', forge: 'gitlab', host: 'gitlab.example', repo: 'shop', number: 7, ref: '!7', url: 'https://gitlab.example/shop/7', title: 'Panier', state: 'open', branch: 'b', target: 'main',
  headSha: 'a'.repeat(40), pipeline: 'ok', approvals: { given: 0 }, mergeable: true, openThreads: 0, updatedAt: AT, sessions: [], machineId: 'local' };
const patchOf = (w: string) => `@@ -1,3 +1,4 @@\n const a = 1;\n-old ${w}\n+new ${w}\n+more ${w}\n end`;
const file = (path: string, extra: Partial<PrFile> = {}): PrFile => ({ path, added: 2, removed: 1, patch: patchOf(path), print: patchPrint(patchOf(path)), ...extra });
const FILES = [file('src/cart.ts'), file('src/pay/tax.ts'), file('test/cart.test.ts'), file('src/locales/fr.json')];
const detail = (extra: Partial<PrDetail> = {}): PrDetail => ({ pr: PR, description: '', author: 'ana', reviewers: [], labels: [], issues: [], jobs: [], threads: [], files: FILES, commits: [], mergeCommand: '', mergeBlockers: [], ...extra });
const ctx: TalkContext = { now: NOW, down: false, draft: () => '', setDraft: () => {}, failed: () => undefined, pending: () => false, onReply: () => {}, onResolve: () => {}, onComment: () => {} };
const show = (d: Partial<PrDetail> = {}, props: Partial<PrChangesProps> = {}) => {
  const readFile = vi.fn((_: string) => Promise.resolve(patchOf('loaded'))), onSeen = vi.fn(), onReload = vi.fn();
  const ui = (d2: Partial<PrDetail>, more: Partial<PrChangesProps>) => <LangProvider lang="fr"><PrChanges detail={detail(d2)} ctx={ctx} seen={{}} onSeen={onSeen} readFile={readFile} onReload={onReload} reason={e => (e as Error).message} {...more} /></LangProvider>;
  const r = render(ui(d, props));
  return { ...r, readFile, onSeen, onReload, again: (d2: Partial<PrDetail>, more: Partial<PrChangesProps> = {}) => r.rerender(ui(d2, { ...props, ...more })) };
};
const region = (path: string) => screen.getByRole('region', { name: path });
const shown = () => screen.getAllByRole('region').map(r => r.getAttribute('aria-label'));
const words = (el: Element) => [...el.querySelectorAll('.prp-ln:not(.none):not(.hunk)')].map(l => l.lastElementChild!.textContent);

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('the changed files', () => {
  it('are listed by folder with their counts, then shown one under the other', () => {
    show({ threads: [{ id: 't', resolvable: true, resolved: false, file: 'src/cart.ts', line: 2, comments: [{ id: 'c', author: 'lea', at: AT, body: 'Pourquoi ?' }] }] });
    const list = screen.getByRole('navigation', { name: 'Fichiers modifiés' });
    expect([...list.querySelectorAll('.prp-fd')].map(x => x.textContent)).toEqual(['src', 'src/pay', 'test', 'src/locales']);
    expect(within(list).getAllByRole('button').map(b => b.textContent)).toEqual(['cart.ts1+2 −1', 'tax.ts+2 −1', 'cart.test.ts+2 −1', 'fr.json+2 −1']);
    expect(shown()).toEqual(FILES.map(f => f.path));
    // The thread sits under its line.
    const line = [...region('src/cart.ts').querySelectorAll('.prp-code > div')].find(x => x.textContent!.includes('Pourquoi'))!;
    expect(line.querySelector('.prp-ln')).toHaveTextContent('new src/cart.ts');
  });

  it('unified and side by side show the same lines; the choice is kept', () => {
    const r = show();
    const before = words(region('src/cart.ts'));
    expect(before).toEqual(['const a = 1;', 'old src/cart.ts', 'new src/cart.ts', 'more src/cart.ts', 'end']);
    fireEvent.click(screen.getByRole('button', { name: 'Côte à côte' }));
    const after = words(region('src/cart.ts'));
    expect([...new Set(after)].sort()).toEqual([...before].sort());
    r.unmount();
    show();
    expect(screen.getByRole('button', { name: 'Côte à côte' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('« Vu » folds a file and falls when its change does', () => {
    const { onSeen, again } = show();
    expect(screen.getByText('0 sur 4 fichiers vus')).toBeTruthy();
    fireEvent.click(within(region('src/cart.ts')).getByRole('checkbox', { name: 'Vu' }));
    expect(onSeen).toHaveBeenCalledWith('src/cart.ts', FILES[0]!.print);
    const seen = { 'src/cart.ts': FILES[0]!.print! };
    again({}, { seen });
    expect(screen.getByText('1 sur 4 fichiers vus')).toBeTruthy();
    expect(words(region('src/cart.ts'))).toEqual([]);
    fireEvent.click(within(region('src/cart.ts')).getByRole('checkbox', { name: 'Vu' }));
    expect(onSeen).toHaveBeenLastCalledWith('src/cart.ts', null);
    again({ files: [file('src/cart.ts', { patch: patchOf('changed'), print: patchPrint(patchOf('changed')) }), ...FILES.slice(1)] }, { seen });
    expect(within(region('src/cart.ts')).getByRole('checkbox', { name: 'Vu' })).not.toBeChecked();
    expect(words(region('src/cart.ts'))).toContain('new changed');
  });
  it('a daemon that keeps no mark offers none; one that gives no print still has the patch to go by', () => {
    const r = show({}, { seen: undefined });
    expect(screen.queryByRole('checkbox', { name: 'Vu' })).toBeNull();
    expect(screen.queryByText(/fichiers vus/)).toBeNull();
    r.unmount();
    show({ files: [file('a.ts', { print: undefined })] }, { seen: { 'a.ts': patchPrint(patchOf('a.ts')) } });
    expect(screen.getByRole('checkbox', { name: 'Vu' })).toBeChecked();
  });

  it('hides tests and translations, says how many, and offers nothing when that would hide everything', () => {
    const r = show();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cacher tests et traductions (2)' }));
    expect(shown()).toEqual(['src/cart.ts', 'src/pay/tax.ts']);
    r.unmount();
    show({ files: FILES.slice(2) });
    expect(screen.queryByRole('checkbox', { name: /Cacher/ })).toBeNull();
    expect(shown()).toHaveLength(2);
  });

  it('« Depuis ton passage » only when the forge can tell; « Vu » stays about the whole change', () => {
    const r = show();
    expect(screen.queryByRole('button', { name: 'Depuis ton passage' })).toBeNull();
    r.unmount();
    const { onSeen } = show({ sinceMe: { from: 'b', files: [file('src/cart.ts', { patch: patchOf('since'), print: 'other' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Depuis ton passage' }));
    expect(shown()).toEqual(['src/cart.ts']);
    expect(words(region('src/cart.ts'))).toContain('new since');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Vu' }));
    expect(onSeen).toHaveBeenCalledWith('src/cart.ts', FILES[0]!.print);
    fireEvent.click(screen.getByRole('button', { name: 'Toute la MR' }));
    expect(shown()).toHaveLength(4);
  });

  it('a file past the limit is folded until asked for', () => {
    show({ files: [file('big.ts', { added: BIG_LINES, removed: 1 }), file('ok.ts', { added: BIG_LINES, removed: 0 })] });
    expect(words(region('ok.ts'))).not.toEqual([]);
    expect(region('big.ts')).toHaveTextContent('Gros fichier, 261 lignes changées.');
    fireEvent.click(within(region('big.ts')).getByRole('button', { name: 'Afficher' }));
    expect(words(region('big.ts'))).toContain('new big.ts');
  });

  it('a patch left out loads on demand; a moved branch says so, another failure can be tried again', async () => {
    const { readFile, onReload } = show({ files: [file('long.ts', { patch: undefined, more: true })] });
    const load = async (name = 'Charger') => { fireEvent.click(screen.getByRole('button', { name })); await act(async () => {}); };
    readFile.mockRejectedValueOnce({ message: 'HTTP 502' }).mockRejectedValueOnce({ code: 'stale', message: 'moved' });
    await load();
    expect(screen.getByRole('alert')).toHaveTextContent('Lecture impossible : HTTP 502');
    await load('Réessayer');
    expect(screen.getByRole('alert')).toHaveTextContent('La branche a bougé depuis ta lecture.');
    fireEvent.click(screen.getByRole('button', { name: 'Relire' }));
    expect(onReload).toHaveBeenCalled();
  });
  it('once loaded, its lines are there', async () => {
    const { readFile } = show({ files: [file('long.ts', { patch: undefined, more: true, added: 900 })] });
    fireEvent.click(screen.getByRole('button', { name: 'Charger' }));
    await act(async () => {});
    expect(readFile).toHaveBeenCalledWith('long.ts');
    expect(words(region('long.ts'))).toContain('new loaded');
  });

  it('new, deleted, renamed and binary files say what they are', () => {
    show({ files: [file('new.ts', { change: 'added' }), file('gone.ts', { change: 'removed' }), file('b.ts', { change: 'renamed', from: 'a.ts', added: 0, removed: 0, patch: undefined }), file('logo.png', { added: 0, removed: 0, patch: undefined }), file('old-daemon.ts', { patch: undefined })] });
    expect(region('new.ts').querySelector('header')).toHaveTextContent('nouveau');
    expect(region('gone.ts').querySelector('header')).toHaveTextContent('supprimé');
    expect(region('b.ts')).toHaveTextContent('renommé depuis a.tsVuRenommé, sans autre changement.');
    expect(region('logo.png')).toHaveTextContent('Pas de texte à montrer : fichier binaire ou vide.');
    expect(region('old-daemon.ts')).toHaveTextContent('Les lignes de ce fichier ne sont pas disponibles ici.');
  });

  it('a thread whose line is gone is still shown, under its file', () => {
    show({ threads: [{ id: 't', resolvable: true, resolved: false, file: 'src/cart.ts', line: 999, comments: [{ id: 'c', author: 'lea', at: AT, body: 'Ligne partie' }] }] });
    expect(region('src/cart.ts').querySelector('.prp-code > :last-child')).toHaveTextContent('Ligne partie');
  });

  it('an old comment is not put on the line that took its number, and « Voir dans le diff » goes to its file', () => {
    const scroll = vi.fn(); Element.prototype.scrollIntoView = scroll;
    show({ threads: [{ id: 't', resolvable: true, resolved: false, file: 'src/pay/tax.ts', line: 2, code: '+const ttl = 30;', comments: [{ id: 'c', author: 'lea', at: AT, body: 'Trop court' }] }] }, { at: { file: 'src/pay/tax.ts', line: 2, code: '+const ttl = 30;' } });
    expect(document.querySelector('.hit')).toBeNull();
    expect(region('src/pay/tax.ts').querySelector('.prp-code > :last-child')).toHaveTextContent('Trop court');
    expect(scroll.mock.contexts).toEqual([region('src/pay/tax.ts')]);
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('107 files: only those near the screen draw their lines, and « Voir dans le diff » opens its own even ticked', () => {
    const watched = new Map<Element, (e: { isIntersecting: boolean }[]) => void>();
    vi.stubGlobal('IntersectionObserver', class { constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {} observe(el: Element) { watched.set(el, this.cb); } disconnect() {} });
    const files = Array.from({ length: 107 }, (_, i) => file(`src/f${i}.ts`));
    show({ files }, { at: { file: 'src/f90.ts', line: 2 }, seen: { 'src/f90.ts': files[90]!.print! } });
    expect(screen.getAllByRole('region')).toHaveLength(107);
    expect(document.querySelectorAll('.prp-ln')).toHaveLength(6);
    expect(region('src/f90.ts').querySelector('.hit')).toHaveTextContent('new src/f90.ts');
    const code = region('src/f3.ts').querySelector('.prp-code')!;
    expect((code as HTMLElement).style.height).toBe('128px');
    act(() => watched.get(code)!([{ isIntersecting: true }]));
    expect(document.querySelectorAll('.prp-ln')).toHaveLength(12);
    act(() => watched.get(region('src/f3.ts').querySelector('.prp-code')!)!([{ isIntersecting: false }]));
    expect(document.querySelectorAll('.prp-ln')).toHaveLength(6);
  });
});
