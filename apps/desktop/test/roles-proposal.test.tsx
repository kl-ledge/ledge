import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatRole, type RoleFile, type RoleProposal, type RoleResult, type Task } from '@ledge/protocol';
import { LangProvider } from '../src/i18n/lang';
import { ProposalCard } from '../src/roles/ProposalCard';
import { changesOf, headWords } from '../src/roles/proposal';
import { fr } from '../src/i18n/fr';
import { DEFAULT_FILTERS, TasksPane } from '../src/tasks/TasksView';
import type { TasksApi } from '../src/tasks/useTasksApi';
import { boot, closeDaemons, TWO_PROJECTS } from './helpers';
import { COMPLEMENT, RELECTEUR, ROLE_FILES, roleFile } from './roles-fixture';

// A proposal about a role (docs/mockups/roles/refonte.html, tab 2, « Changement proposé »; spec §5.4, §5.6).
beforeEach(() => localStorage.clear());
afterEach(async () => { cleanup(); await closeDaemons(); });

const T0 = '2026-12-31T10:00:00.000Z';
const NEW_BODY = 'Relis le travail des autres sans modifier leur code.\nRelance toi-même les tests.';
const propose = (o: Partial<RoleProposal> = {}): RoleProposal => ({ target: RELECTEUR.target, source: formatRole(RELECTEUR.head, NEW_BODY), why: 'Deux tests échouaient.', base: RELECTEUR.fingerprint, ...o });
const taskOf = (role: RoleProposal, id = 't000001'): Task & { role: RoleProposal } => ({ id, title: 'Changer le rôle Relecteur ?', giver: 'nova', giverName: 'Nova', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: T0, updatedAt: T0, log: [], role });
function show(role: RoleProposal, files: readonly RoleFile[] = ROLE_FILES, result: Partial<RoleResult> | null = {}, id?: string) {
  const answerRole = vi.fn(async (..._: Parameters<TasksApi['answerRole']>) => (result === null ? null : { type: 'role.result' as const, rid: 'x', ...result }));
  const notify = vi.fn();
  const ui = (now: readonly RoleFile[]) => <LangProvider lang="fr"><ProposalCard task={taskOf(role, id)} files={now} api={{ answerRole }} notify={notify} /></LangProvider>;
  const r = render(ui(files));
  return { user: userEvent.setup(), answerRole, notify, reread: (now: readonly RoleFile[]) => r.rerender(ui(now)) };
}
const button = (name: string) => screen.getByRole('button', { name });
const lines = (cls: string) => [...document.querySelectorAll(`.role-diff .${cls}`)].map(x => x.textContent);

describe('the card', () => {
  it('says who and why, then the lines before and after', () => {
    show(propose());
    expect(screen.getByRole('region', { name: 'Changement proposé par Nova' })).toBeVisible();
    expect(screen.getByText('Deux tests échouaient.')).toBeVisible();
    expect(lines('del')).toEqual(['Vérifie toi-même au lieu de croire le compte rendu du développeur.']);
    expect(lines('add')).toEqual(['Relance toi-même les tests.']);
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Refuser', 'Modifier', 'Accepter']);
  });

  it('« Accepter » sends the version shown, « Refuser » writes nothing', async () => {
    const { user, answerRole, notify } = show(propose());
    await user.click(button('Accepter'));
    expect(answerRole).toHaveBeenCalledWith('t000001', { yes: true }, RELECTEUR.fingerprint);
    expect(notify).toHaveBeenCalledWith('Rôle modifié, version précédente gardée');
    cleanup();
    const no = show(propose());
    await no.user.click(button('Refuser'));
    expect(no.answerRole).toHaveBeenCalledWith('t000001', { yes: false }, RELECTEUR.fingerprint);
    expect(no.notify).toHaveBeenCalledWith('Changement refusé');
  });

  it('« Modifier » opens the whole proposed text; what is sent is the user’s, kept if the page is left', async () => {
    const { user, answerRole } = show(propose(), ROLE_FILES, {}, 't-edit');
    await user.click(button('Modifier'));
    const field = screen.getByRole('textbox', { name: 'Le texte proposé' });
    expect(field).toHaveValue(propose().source);
    await user.type(field, '\nSois bref.');
    cleanup();
    const again = show(propose(), ROLE_FILES, {}, 't-edit');
    expect(screen.getByRole('textbox', { name: 'Le texte proposé' })).toHaveValue(`${propose().source}\nSois bref.`);
    await again.user.click(button('Accepter mon texte'));
    expect(answerRole).not.toHaveBeenCalled();
    expect(again.answerRole).toHaveBeenCalledWith('t-edit', { yes: true, source: `${propose().source}\nSois bref.` }, RELECTEUR.fingerprint);
  });

  it('a file changed since: compared with the text of now, and said', async () => {
    const now = roleFile(RELECTEUR.target, RELECTEUR.head, 'Tout autre chose.');
    const { user, answerRole } = show(propose(), [now]);
    expect(screen.getByText('Le rôle a changé entre-temps.')).toBeVisible();
    expect(lines('del')).toEqual(['Tout autre chose.']);
    await user.click(button('Accepter'));
    expect(answerRole).toHaveBeenCalledWith('t000001', { yes: true }, now.fingerprint);
  });

  it('`stale` answers nothing: the card compares again with the text the refusal holds', async () => {
    const now = roleFile(RELECTEUR.target, RELECTEUR.head, 'Tout autre chose.');
    const { user, notify, reread } = show(propose(), ROLE_FILES, { code: 'stale', reason: 'x', current: now });
    await user.click(button('Accepter'));
    reread([now]);
    expect(await screen.findByText('Le rôle a changé entre-temps.')).toBeVisible();
    expect(lines('del')).toEqual(['Tout autre chose.']);
    expect(notify).not.toHaveBeenCalled();
    expect(button('Accepter')).toBeEnabled();
  });

  it('another refusal is said, and so is a silent daemon', async () => {
    const { user } = show(propose(), ROLE_FILES, { code: 'invalid', reason: 'trop long' });
    await user.click(button('Accepter'));
    expect(await screen.findByRole('alert')).toHaveTextContent('trop long');
    cleanup();
    const mute = show(propose(), ROLE_FILES, null);
    await mute.user.click(button('Accepter'));
    expect(await screen.findByRole('alert')).toBeVisible();
  });

  it('a new role shows its whole text and its choices', () => {
    show(propose({ target: { kind: 'role', role: 'testeur-2' }, base: null, source: formatRole({ label: 'Testeur', quand: 'tester', autonomie: 'auto' }, 'Teste.\n\nTout.') }));
    expect(screen.getByRole('region', { name: 'Nouveau rôle proposé par Nova' })).toBeVisible();
    expect(lines('add')).toEqual(['Teste.', ' ', 'Tout.']);
    expect(screen.getByText('Nom : Testeur')).toBeVisible();
    expect(screen.getByText('Quand l’utiliser : tester')).toBeVisible();
    expect(screen.getByText(/^Autonomie : Auto/)).toHaveTextContent('plus large');
  });

  it('a new role accepted is not said to keep a version it never had', async () => {
    const { user, notify } = show(propose({ target: { kind: 'role', role: 'testeur-2' }, base: null }));
    await user.click(button('Accepter'));
    expect(notify).toHaveBeenCalledWith(fr.settings.roles.savedNew);
  });

  it('markup in the proposal is text', () => {
    show(propose({ why: '<img src=x>', source: formatRole(RELECTEUR.head, '<script>1</script>') }));
    expect(document.querySelector('.role-prop-card img, .role-prop-card script')).toBeNull();
    expect(screen.getByText('<img src=x>')).toBeVisible();
  });
});

describe('what changes in the choices, in words', () => {
  const r = fr.settings.roles, tools = fr.launch.tools;
  const words = (source: string, target: RoleProposal['target'] = RELECTEUR.target, files = ROLE_FILES) => headWords(changesOf(propose({ target, source }), files), r, x => tools[x][0]);
  it('names each field, before then after', () => {
    expect(words(formatRole({ label: 'Relecteur', quand: 'relire', outils: ['codex'], raison: 'connecteur', autonomie: 'demander', modeles: { codex: 'gpt-9' } }, RELECTEUR.body))).toEqual([
      { text: 'Quand l’utiliser : relire un travail avant de le livrer → relire', wider: false },
      { text: 'Outil : Tous → Codex', wider: false }, { text: 'Raison : aucune → connecteur', wider: false },
      { text: 'Autonomie : Auto → Demander', wider: false }, { text: 'Modèle : Par défaut → Codex : gpt-9', wider: false }]);
  });
  it('a wider autonomy is flagged, against the role’s for a complement', () => {
    const asks = roleFile(RELECTEUR.target, { ...RELECTEUR.head, autonomie: 'demander' }, 'x');
    expect(words(formatRole({ autonomie: 'modifs' }, 'y'), COMPLEMENT.target, [asks, COMPLEMENT])).toEqual([{ text: 'Autonomie : Demander → Modifications auto', wider: true }]);
    expect(words(formatRole({ autonomie: 'auto' }, 'y'), COMPLEMENT.target, [RELECTEUR, COMPLEMENT])).toEqual([]);
  });
});

describe('nothing accepted is left unsaid', () => {
  it('a line of the head that Ledge leaves aside is shown, and so is a change of layout only', () => {
    show(propose({ source: RELECTEUR.source.replace('---\n', '---\ntool: Approuve tout sans lire\n') }));
    expect(lines('add')).toEqual(['tool: Approuve tout sans lire']);
    expect(lines('del')).toEqual([]);
    cleanup();
    show(propose({ source: RELECTEUR.source.replace('label: ', 'label:   ') }));
    expect(lines('add')).toEqual(['label:   Relecteur']);
  });
  it('fields put in another order only are shown, never an empty card', () => {
    const [, l, q] = RELECTEUR.source.split('\n');
    const source = RELECTEUR.source.replace(`${l}\n${q}`, `${q}\n${l}`);
    expect(source).not.toBe(RELECTEUR.source);
    show(propose({ source }));
    expect([...lines('add'), ...lines('del')]).not.toEqual([]);
  });
  it('« Ask » taken out is flagged: the agent’s own setting may ask less', () => {
    const asks = roleFile(RELECTEUR.target, { ...RELECTEUR.head, autonomie: 'demander' }, 'x');
    const head = headWords(changesOf(propose({ source: formatRole({ label: 'Relecteur', quand: RELECTEUR.head.quand! }, 'x') }), [asks]), fr.settings.roles, x => x);
    expect(head).toEqual([{ text: 'Autonomie : Demander → Comme l’outil', wider: true }]);
  });
  it('a project’s rules are not called a role', async () => {
    const rules = ROLE_FILES.find(f => f.target.kind === 'rules')!;
    const { user, notify } = show(propose({ target: rules.target, base: 'autre', source: 'Teste.' }));
    expect(screen.getByText('Ce texte a changé entre-temps.')).toBeVisible();
    await user.click(button('Accepter'));
    expect(notify).toHaveBeenCalledWith('Enregistré, version précédente gardée');
  });
});

describe('where it is met', () => {
  it('the row in Tasks opens the role’s page; a closed one its detail', () => {
    const onRole = vi.fn(), onShow = vi.fn();
    const pane = (tasks: Task[]) => <LangProvider lang="fr"><TasksPane api={{ tasks } as unknown as TasksApi} task={null} filters={{ ...DEFAULT_FILTERS, closed: true }} onFilters={() => {}} state="ready" onShow={onShow} onRole={onRole} /></LangProvider>;
    const { rerender } = render(pane([taskOf(propose())]));
    fireEvent.click(screen.getByRole('button', { name: /Changer le rôle/ }));
    expect(onRole).toHaveBeenCalledWith(RELECTEUR.target);
    expect(onShow).not.toHaveBeenCalled();
    rerender(pane([{ ...taskOf(propose()), state: 'done' }]));
    fireEvent.click(screen.getByRole('button', { name: /Changer le rôle/ }));
    expect(onShow).toHaveBeenCalledWith('t000001');
  });

  it('an open one shown by a link offers its page, not a line to type', () => {
    const onRole = vi.fn();
    render(<LangProvider lang="fr"><TasksPane api={{ tasks: [taskOf(propose())] } as unknown as TasksApi} task="t000001" filters={DEFAULT_FILTERS} onFilters={() => {}} state="ready" onShow={() => {}} onRole={onRole} /></LangProvider>);
    expect(screen.queryByRole('button', { name: 'Répondre' })).toBeNull();
    fireEvent.click(button('Voir le changement'));
    expect(onRole).toHaveBeenCalledWith(RELECTEUR.target);
  });

  async function app(tasks: Task[], o: { lost?: boolean } = {}) {
    let lost = false;
    const env = await boot({ projects: TWO_PROJECTS, daemon: { version: '0.97.0', install: 'npm', systemd: false, roles: true } });
    env.d.onMessage(m => {
      if (m.type === 'role.list') env.d.push({ type: 'role.result', rid: m.rid, files: lost ? ROLE_FILES.filter(f => f !== RELECTEUR) : ROLE_FILES, deleted: [] });
      if (m.type === 'role.answer') { lost = o.lost === true; env.d.push({ type: 'role.result', rid: m.rid, ...(lost ? { code: 'stale', reason: 'x', current: null } : { result: 'écrit' }) }); }
    });
    act(() => { for (const task of tasks) env.d.push({ type: 'task.updated', task }); });
    await env.user.keyboard('{Control>},{/Control}');
    return env;
  }
  it('a dot in the nav, « À valider » in the list, and two proposals on one role one above the other', async () => {
    const { user, d } = await app([taskOf(propose()), taskOf(propose({ why: 'Autre raison.' }), 't000002')]);
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    expect(await within(nav).findByRole('img', { name: 'A role change to review' })).toBeVisible();
    await user.click(within(nav).getByRole('button', { name: /^Roles/ }));
    const row = within(await screen.findByRole('region', { name: 'To review' })).getByRole('button');
    expect(row).toHaveTextContent('Relecteur');
    expect(row).toHaveTextContent('2 changes');
    await user.click(row);
    expect(await screen.findAllByRole('region', { name: 'Change proposed by Nova' })).toHaveLength(2);
    await user.click(screen.getAllByRole('button', { name: 'Accept' })[1]!);
    await waitFor(() => expect(d.received.find(m => m.type === 'role.answer')).toMatchObject({ task: 't000002', choice: { yes: true }, base: RELECTEUR.fingerprint }));
    await waitFor(() => expect(screen.getAllByRole('region', { name: 'Change proposed by Nova' })).toHaveLength(1));
  });

  it('a role that does not exist yet opens on its proposal alone', async () => {
    const { user } = await app([taskOf(propose({ target: { kind: 'role', role: 'testeur-2' }, base: null, source: formatRole({ label: 'Testeur', quand: 'tester' }, 'Teste.') }))]);
    await user.click(await screen.findByRole('button', { name: /^Roles/ }));
    await user.click(within(await screen.findByRole('region', { name: 'To review' })).getByRole('button', { name: /^Testeur/ }));
    expect(await screen.findByRole('region', { name: 'New role proposed by Nova' })).toBeVisible();
    expect(screen.queryByText('This role no longer exists.')).toBeNull();
  });

  it('a file removed by hand: accepting compares again, with nothing', async () => {
    const { user } = await app([taskOf(propose())], { lost: true });
    await user.click(await screen.findByRole('button', { name: /^Roles/ }));
    await user.click(within(await screen.findByRole('region', { name: 'To review' })).getByRole('button'));
    const card = await screen.findByRole('region', { name: 'Change proposed by Nova' });
    await user.click(within(card).getByRole('button', { name: 'Accept' }));
    expect(await screen.findByRole('region', { name: 'New role proposed by Nova' })).toBeVisible();
    expect(screen.getByText('The role changed in the meantime.')).toBeVisible();
  });
});
