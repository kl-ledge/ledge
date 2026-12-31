// « Confier à un agent » (docs/mockups/mr-pr/index.html, the window; docs/superpowers/specs/2026-12-31-mr-pr-design.md, §7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DaemonClient } from '@ledge/fleet';
import type { ClientMessage, PrThread, RoleFile, ServerMessage } from '@ledge/protocol';
import { LangProvider } from '../../src/i18n/lang';
import { DelegateModal, type DelegateModalProps, type Delegation } from '../../src/forge/DelegateModal';
import { savePick } from '../../src/launch/modelPrefs';
import { forgetModels } from '../../src/launch/useModels';
import { ROLE_FILES, roleFile } from '../roles-fixture';

beforeEach(() => { localStorage.clear(); forgetModels(); });
afterEach(cleanup);

const thread = (id: string, author = 'lea.martin', extra: Partial<PrThread> = {}): PrThread => ({ id, resolvable: true, resolved: false, file: 'src/cart.ts', line: 14, comments: [{ author, at: '2026-12-31T10:00:00Z', body: 'Pourquoi ?' }], ...extra } as PrThread);
const PR = { ref: '!218', title: 'Garder le panier', repo: 'boutique/api', branch: 'feat/218', target: 'main', author: 'ana', me: 'ana' };
const OTTO = { id: 'local:otto', name: 'Otto', provider: 'anthropic' as const };

function open(o: Partial<DelegateModalProps> & { roles?: boolean; files?: RoleFile[]; lang?: 'fr' | 'en' } = {}) {
  const { roles = true, files = [...ROLE_FILES], lang = 'fr', ...props } = o;
  const fns = new Set<(m: ServerMessage) => void>();
  const emit = (m: ServerMessage) => { for (const f of [...fns]) f(m); };
  const client = {
    send(m: ClientMessage) {
      if (m.type === 'role.list') queueMicrotask(() => act(() => emit({ type: 'role.result', rid: m.rid, files, deleted: [] })));
      if (m.type === 'models.list') queueMicrotask(() => act(() => emit({ type: 'models.listing', requestId: m.requestId, tool: m.tool, models: [{ id: `${m.tool}-a`, label: `${m.tool} A`, isDefault: true }, { id: `${m.tool}-b`, label: `${m.tool} B` }] })));
    },
    onMessage: (f: (m: ServerMessage) => void) => { fns.add(f); return () => { fns.delete(f); }; }
  } as unknown as DaemonClient;
  const onDelegate = vi.fn<(d: Delegation) => Promise<void>>(async () => {}), onClose = vi.fn();
  render(<LangProvider lang={lang}><DelegateModal client={client} daemon={{ version: '0.98.0', install: 'npm', systemd: false, ompApproval: true, agy: true, ...(roles ? { roles: true } : {}) }} usage={{ groups: [], threshold: 0.8, now: Date.now() }}
    project={{ id: 'shop', name: 'Boutique' }} pr={PR} kind="fix" threads={[]} present={null} here onDelegate={onDelegate} onClose={onClose} {...props} /></LangProvider>);
  const user = userEvent.setup();
  return { user, onDelegate, onClose, sent: async () => { await user.click(screen.getByRole('button', { name: 'Confier' })); return onDelegate.mock.calls.at(-1)?.[0]; } };
}
const radio = (name: RegExp | string) => screen.queryByRole<HTMLInputElement>('radio', { name });
const prompt = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Consigne' });
const merge = () => screen.queryByRole<HTMLInputElement>('checkbox', { name: /^Fusionner ensuite/ });

describe('who it is handed to', () => {
  it('the agent on the branch first', async () => {
    const { sent } = open({ present: OTTO, threads: [thread('t1')] });
    expect(screen.getAllByRole('radio').slice(0, 2).map(r => [r.closest('label')!.textContent, (r as HTMLInputElement).checked])).toEqual([['OttoDéjà sur cette branche', true], ['Nouvel agentDans une copie à part de api', false]]);
    expect(await sent()).toEqual({ session: 'local:otto', kind: 'fix', threads: ['t1'], followUp: false, mergeAfter: false, prompt: 'Traite la remarque ouverte. Ajoute un test.' });
  });
  it('else a new one, with the default agent and the model remembered for the project', async () => {
    savePick('shop', 'claude', { model: 'claude-b', effort: null });
    const { sent } = open({ failedJob: 'lint' });
    expect(radio(/Déjà sur/)).toBeNull(); expect(radio(/^Nouvel agent/)!.checked).toBe(true);
    expect((await sent())!.launch).toEqual({ tool: 'claude', model: 'claude-b' });
  });
  it('choosing an agent chooses the new one', async () => {
    const { user, sent } = open({ present: OTTO, failedJob: 'lint' });
    await user.click(screen.getByRole('button', { name: /^Agent :/ }));
    await user.click(within(screen.getByRole('group', { name: 'Agent' })).getByRole('button', { name: /^Codex/ }));
    expect(radio(/^Nouvel agent/)!.checked).toBe(true);
    const d = await sent();
    expect(d).toMatchObject({ launch: { tool: 'codex' } }); expect(d!.session).toBeUndefined();
  });
  it('a role, only from a daemon that has them', async () => {
    const own = roleFile({ kind: 'role', role: 'fixeur' }, { label: 'Fixeur', quand: 'corriger', outils: ['codex'], modeles: { codex: 'codex-b' } , raison: 'habitude' }, 'x');
    const { user, sent } = open({ files: [own], failedJob: 'lint' });
    await user.click(screen.getByRole('button', { name: /^Rôle/ })); await user.click(await screen.findByRole('menuitem', { name: /Fixeur/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Agent :/ }).getAttribute('aria-label')).toMatch(/Codex.*codex B/));
    expect((await sent())!.launch).toEqual({ tool: 'codex', role: 'fixeur', toolFromRole: true });
    cleanup();
    open({ roles: false }); expect(screen.queryByRole('button', { name: /^Rôle/ })).toBeNull();
  });
  it('a role that cannot be read stops a new agent, not the one already there', async () => {
    const bad = { ...roleFile({ kind: 'role', role: 'fixeur' }, { label: 'Fixeur', quand: 'corriger' }, 'x') };
    const rules = { ...roleFile({ kind: 'rules', project: 'shop' }, {}, 'x'), error: 'illisible' };
    const { user } = open({ present: OTTO, files: [bad] });
    await user.click(screen.getByRole('button', { name: /^Rôle/ })); await user.click(await screen.findByRole('menuitem', { name: /Fixeur/ }));
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    open({ files: [bad, rules] });
    await userEvent.click(screen.getByRole('button', { name: /^Rôle/ }));
    expect((await screen.findByRole('menuitem', { name: /Fixeur/ })).getAttribute('aria-disabled') ?? (screen.getByRole('menuitem', { name: /Fixeur/ }) as HTMLButtonElement).disabled).toBeTruthy();
  });
  it('a repository not on this PC: the clone is said for a new agent only', async () => {
    const { user } = open({ present: OTTO, here: false });
    const said = 'Ce dépôt n’est pas sur ce PC : Ledge le clone d’abord dans son dossier, sans toucher aux tiens.';
    expect(screen.queryByText(said)).toBeNull();
    await user.click(radio(/^Nouvel agent/)!);
    expect(screen.getByText(said)).toBeTruthy();
    cleanup(); open(); expect(screen.queryByText(said)).toBeNull();
  });
});

describe('a request to correct', () => {
  it('its open threads, here or in a follow-up request', async () => {
    const { user, sent } = open({ threads: [thread('t1'), thread('t2', 'marc')] });
    expect(screen.getByRole('heading', { name: 'Confier à un agent' })).toBeTruthy(); expect(screen.getByText('!218 · Garder le panier')).toBeTruthy();
    expect(prompt().value).toBe('Traite les 2 remarques ouvertes. Ajoute un test pour chacune.');
    expect(radio('Corriger dans cette MR')!.checked).toBe(true);
    await user.click(radio('Corriger dans une MR de suite, créée après ton accord')!);
    expect(await sent()).toMatchObject({ threads: ['t1', 't2'], followUp: true });
  });
  it('a failed job: no follow-up choice', async () => {
    const { sent } = open({ failedJob: 'test-unit' });
    expect(prompt().value).toBe('Le job test-unit échoue sur !218. Trouve la cause et corrige.');
    expect(radio(/^Corriger/)).toBeNull(); expect(await sent()).toMatchObject({ threads: [], followUp: false });
  });
  it('threads, a failed job and a conflict together are all asked for', () => {
    open({ threads: [thread('t1')], failedJob: 'lint', conflict: true });
    expect(prompt().value).toBe('Résous le conflit avec main. Traite la remarque ouverte. Ajoute un test. Le job lint échoue sur !218. Trouve la cause et corrige.');
  });
  it('one thread alone names who wrote it, and where', () => {
    open({ threads: [thread('t1')], only: true });
    expect(prompt().value).toBe('Traite la remarque de Lea (cart.ts, ligne 14). Ajoute un test.');
  });
  it('« Fusionner ensuite » is off, and sent when ticked', async () => {
    const { user, sent } = open({ failedJob: 'lint' });
    expect(merge()!.checked).toBe(false); await user.click(merge()!);
    expect(await sent()).toMatchObject({ mergeAfter: true });
    expect(screen.getByText('Il pousse ses corrections sur la branche feat/218. Ses textes attendent ton accord.')).toBeTruthy();
  });
  it('says where it pushes: a new branch for a follow-up request', async () => {
    const { user } = open({ threads: [thread('t1')] });
    await user.click(radio(/^Corriger dans une MR de suite/)!);
    expect(screen.getByText('Il pousse ses corrections sur une nouvelle branche. Ses textes attendent ton accord.')).toBeTruthy();
  });
});

describe('a request to review', () => {
  const pr = { ...PR, author: 'lea.martin' };
  it('no code, no merge, no follow-up', async () => {
    const { sent } = open({ kind: 'review', pr, threads: [thread('t1')] });
    expect(screen.getByRole('heading', { name: 'Confier la review' })).toBeTruthy();
    expect(prompt().value).toBe('Relis !218 : erreurs, cas oubliés, tests manquants.');
    expect(merge()).toBeNull(); expect(radio(/^Corriger/)).toBeNull();
    expect(screen.getByText('Il ne touche pas au code. Lea ne voit que ce que tu publies.')).toBeTruthy();
    expect(await sent()).toMatchObject({ kind: 'review', threads: ['t1'], followUp: false, mergeAfter: false });
  });
  it('reviewed once already: what changed since', () => {
    open({ kind: 'review', pr, again: true });
    expect(screen.getByRole('heading', { name: 'Faire vérifier par un agent' })).toBeTruthy();
    expect(prompt().value).toBe('Vérifie que mon commentaire sur !218 est bien traité, puis relis ce qui a changé depuis.');
  });
});

describe('sending', () => {
  it('sends the text as edited; an empty one cannot go', async () => {
    const { user, sent } = open({ failedJob: 'lint' });
    await user.clear(prompt());
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Confier' }).disabled).toBe(true);
    await user.type(prompt(), '  Fais court.  ');
    expect(await sent()).toMatchObject({ prompt: 'Fais court.' });
  });
  it('an agent still in the copy: it is the one offered, and the next press hands over to it', async () => {
    const lou = { id: 'local:lou', name: 'Lou', provider: 'anthropic' as const };
    const onDelegate = vi.fn<(d: Delegation) => Promise<void>>(async d => { if (!d.session) throw { code: 'busy', message: 'an agent still works in the copy', session: 'local:lou' }; });
    const { user, onClose } = open({ failedJob: 'lint', onDelegate, agentOf: id => (id === lou.id ? lou : null) });
    await user.click(screen.getByRole('button', { name: 'Confier' }));
    expect(screen.getByRole('alert').textContent).toBe('Lou travaille encore dans la copie : confie-lui la MR, ou termine sa session.');
    expect(radio(/^Lou/)!.checked).toBe(true); expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confier' }));
    expect(onDelegate.mock.calls.at(-1)![0]).toMatchObject({ session: 'local:lou' }); expect(onClose).toHaveBeenCalled();
  });
  it('busy for another reason, it is said in the user’s language', async () => {
    const { user } = open({ failedJob: 'lint', onDelegate: async () => { throw { code: 'busy', message: 'this request is already handed to an agent' }; } });
    await user.click(screen.getByRole('button', { name: 'Confier' }));
    expect(screen.getByRole('alert').textContent).toBe('MR non confiée : une autre action est en cours sur cette MR ou PR');
  });
  it('closes once handed over; refused, it stays with the reason and the text', async () => {
    const { user, sent, onClose, onDelegate } = open();
    onDelegate.mockRejectedValueOnce({ message: 'déjà confiée à Nova' });
    await user.type(prompt(), ' Vite.');
    await sent();
    expect((await screen.findByRole('alert')).textContent).toBe('MR non confiée : déjà confiée à Nova'); expect(onClose).not.toHaveBeenCalled(); expect(prompt().value).toMatch(/Vite\.$/);
    await sent(); await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
  it('refused, the keyboard comes back into the window: Escape closes it', async () => {
    let refuse!: (e: unknown) => void;
    const { user, onClose } = open({ failedJob: 'lint', onDelegate: () => new Promise<void>((_, no) => { refuse = no; }) });
    await user.click(screen.getByRole('button', { name: 'Confier' }));
    // A browser takes the keyboard from a button that is no longer enabled; jsdom does not.
    const away = document.body.appendChild(document.createElement('input')); away.focus(); away.remove(); expect(document.activeElement).toBe(document.body);
    refuse({ message: 'non' });
    await screen.findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Confier' })));
    await user.keyboard('{Escape}'); expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('is sent once, however often it is asked', async () => {
    let done!: () => void;
    const onDelegate = vi.fn(() => new Promise<void>(r => { done = r; }));
    const { user } = open({ onDelegate, failedJob: 'lint' });
    await user.click(prompt()); await user.keyboard('{Control>}{Enter}{Enter}{/Control}');
    expect(onDelegate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Confier' }).disabled).toBe(true);
    await act(async () => done());
  });
  it('Escape closes the agents’ list first, then the window; Tab stays in it', async () => {
    const { user, onClose } = open({ failedJob: 'lint' });
    await user.click(screen.getByRole('button', { name: /^Agent :/ }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Agent' })).toBeNull(); expect(onClose).not.toHaveBeenCalled();
    screen.getByRole('button', { name: 'Confier' }).focus(); await user.tab();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}'); expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('in English', () => {
    open({ lang: 'en', threads: [thread('t1'), thread('t2')] });
    expect(screen.getByRole('heading', { name: 'Hand to an agent' })).toBeTruthy();
  });
});
