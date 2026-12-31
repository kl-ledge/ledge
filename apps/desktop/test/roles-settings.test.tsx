import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ClientMessage, RoleFile, RoleTarget, RoleVersion, ServerMessage } from '@ledge/protocol';
import { LangProvider } from '../src/i18n/lang';
import type { NavAction, RoleSpot } from '../src/nav/state';
import { currentDraft, dropDraft } from '../src/roles/draft';
import { idFromName } from '../src/roles/model';
import { NewRole, Roles } from '../src/roles/Roles';
import type { SettingsContext } from '../src/settings/SettingsPage';
import { boot, closeDaemons, PROJECTS, TWO_PROJECTS } from './helpers';
import { BROKEN, COMPLEMENT, OLD, RELECTEUR, ROLE_FILES, roleFile, RULES, TEAMS, written } from './roles-fixture';

// Settings › Rôles (docs/mockups/roles/refonte.html, tab 2; spec §5.4, §5.6).
beforeEach(() => { localStorage.clear(); dropDraft(); });
afterEach(async () => { cleanup(); dropDraft(); await closeDaemons(); });

const same = (a: RoleTarget, b: RoleTarget) => JSON.stringify(a) === JSON.stringify(b);
type Asked<T extends ClientMessage['type']> = Extract<ClientMessage, { type: T }>;

/** A daemon that keeps role files as the real one: a save on another version than the file's is `stale`. */
function daemon(files: RoleFile[] = ROLE_FILES, o: { history?: RoleVersion[]; deleted?: RoleTarget[] } = {}) {
  const sent: ClientMessage[] = [];
  const handlers = new Set<(m: ServerMessage) => void>();
  let now = [...files];
  const push = (m: ServerMessage) => { for (const h of [...handlers]) h(m); };
  const answer = (m: ClientMessage): ServerMessage | null => {
    if (m.type === 'role.list') return { type: 'role.result', rid: m.rid, files: now, deleted: o.deleted ?? [] };
    if (m.type === 'role.history') return { type: 'role.result', rid: m.rid, versions: o.history ?? [] };
    if (m.type !== 'role.save' && m.type !== 'role.delete') return null;
    const file = now.find(f => same(f.target, m.target));
    if ((file?.fingerprint ?? null) !== m.base) return { type: 'role.result', rid: m.rid, code: 'stale', reason: 'le fichier a changé depuis', current: file ?? null };
    now = now.filter(f => f !== file);
    if (m.type === 'role.delete') return { type: 'role.result', rid: m.rid };
    const next = written(m.target, m.source);
    now.push(next);
    return { type: 'role.result', rid: m.rid, files: [next] };
  };
  const client = {
    send(m: ClientMessage) { sent.push(m); queueMicrotask(() => { const r = answer(m); if (r) push(r); }); },
    onMessage(h: (m: ServerMessage) => void) { handlers.add(h); return () => { handlers.delete(h); }; },
    status: () => 'open', onStatus: () => () => {}
  };
  return { client, sent, push,
    /** The file removed by hand: the daemon tells nobody. */
    lose(t: RoleTarget) { now = now.filter(x => !same(x.target, t)); },
    /** The file written by someone else. */
    change(f: RoleFile) { now = [...now.filter(x => !same(x.target, f.target)), f]; push({ type: 'role.changed' }); },
    of: <T extends ClientMessage['type']>(type: T) => sent.filter((m): m is Asked<T> => m.type === type) };
}

function open(d: ReturnType<typeof daemon>, role?: RoleSpot, o: { lang?: 'fr' | 'en'; roles?: boolean } = {}) {
  const notify = vi.fn(), went: NavAction[] = [];
  function Page() {
    const [at, setAt] = useState<RoleSpot | undefined>(role);
    const ctx = { client: d.client, notify, projects: PROJECTS, dispatch: (a: NavAction) => { went.push(a); if (a.type === 'settings') setAt(a.role); },
      machines: [{ id: 'local', label: 'Bureau', status: 'open', ready: true, daemon: { version: '0.97.0', install: 'npm', ...(o.roles === false ? {} : { roles: true }) } }] } as unknown as SettingsContext;
    return <LangProvider lang={o.lang ?? 'fr'}>{at === undefined && <NewRole ctx={ctx} />}<Roles ctx={ctx} at={at} /></LangProvider>;
  }
  render(<Page />);
  return { user: userEvent.setup(), notify, went };
}
const NEWER = roleFile(RELECTEUR.target, RELECTEUR.head, 'Un autre texte.');
const block = (name: string | RegExp) => screen.getByRole('region', { name });
const saveButton = () => screen.queryByRole('button', { name: 'Enregistrer' });
const text = () => screen.getByRole('textbox', { name: 'Consignes' });

describe('the list', () => {
  it('« Partout », then each project with its rules and what it adds; an imposed tool is a tag; the machine is named', async () => {
    open(daemon());
    const all = await screen.findByRole('region', { name: /^Partout/ });
    expect(within(all).getAllByRole('button').map(b => b.querySelector('.set-label')!.textContent)).toEqual(['Cassé', 'Messager Teams', 'Relecteur']);
    expect(within(all).getByRole('button', { name: /^Messager Teams/ })).toHaveTextContent('envoyer un message Teams en mon nom');
    expect(within(all).getByRole('button', { name: /^Messager Teams/ })).toHaveTextContent('Codex');
    const ledge = block('Ledge');
    expect(within(ledge).getByRole('button', { name: /^Règles du projet/ })).toHaveTextContent('2 règles, pour tous les rôles lancés ici');
    expect(within(ledge).getByRole('button', { name: /^Relecteur, en plus/ })).toHaveTextContent('Relis contre le plan');
    expect(within(block('Docs')).getByRole('button', { name: /^Règles du projet/ })).toHaveTextContent('Aucune pour l’instant');
    expect(screen.getByText(/Bureau/)).toBeVisible();
  });

  it('« Anciens rôles » apart, and a file that does not read with its error', async () => {
    open(daemon());
    expect(within(await screen.findByRole('region', { name: 'Anciens rôles' })).getByRole('button', { name: /^Testeur/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /^Cassé/ })).toHaveTextContent('champ inconnu : « couleur »');
  });

  it('a Ledge without roles is asked nothing: the page says to update it', async () => {
    const d = daemon();
    open(d, undefined, { roles: false });
    expect(await screen.findByText(/trop ancien pour les rôles/)).toBeVisible();
    expect(d.sent).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Nouveau rôle' })).toBeNull();
  });

  it('a text of HTML is text', async () => {
    open(daemon([roleFile({ kind: 'role', role: 'x' }, { label: '<b>Gras</b>', quand: '<img src=x>' }, 'a')]));
    expect(await screen.findByText('<b>Gras</b>')).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
  });

  it('a deleted role can be opened again, to take back one of its versions', async () => {
    const d = daemon([], { deleted: [{ kind: 'role', role: 'ancien' }], history: [{ at: '2026-12-30T09:00:00.000Z', by: 'toi', source: RELECTEUR.source }] });
    const { user } = open(d);
    await user.click(within(await screen.findByRole('region', { name: 'Rôles supprimés' })).getByRole('button', { name: /^ancien/ }));
    await user.click(await screen.findByRole('button', { name: 'Revenir à cette version' }));
    expect(d.of('role.save')[0]).toMatchObject({ target: { kind: 'role', role: 'ancien' }, source: RELECTEUR.source, base: null });
    expect(await screen.findByRole('textbox', { name: 'Nom' })).toHaveValue('Relecteur');
  });
});

describe('a role', () => {
  it('opens from its row and is edited in place; saving sends the version it was read at', async () => {
    const d = daemon();
    const { user, notify } = open(d);
    await user.click(await screen.findByRole('button', { name: /^Relecteur relire/ }));
    expect(screen.getByRole('textbox', { name: 'Nom' })).toHaveValue('Relecteur');
    expect(text()).toHaveValue(RELECTEUR.body);
    expect(saveButton()).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Quand l’utiliser' }), ' ou de le fusionner');
    await user.type(text(), '\nSois bref.');
    await user.click(saveButton()!);
    const m = d.of('role.save')[0]!;
    expect(m).toMatchObject({ target: RELECTEUR.target, base: RELECTEUR.fingerprint });
    expect(m.source).toBe('---\nlabel: Relecteur\nquand: relire un travail avant de le livrer ou de le fusionner\nautonomie: auto\n---\n' + RELECTEUR.body + '\nSois bref.');
    await waitFor(() => expect(saveButton()).toBeNull());
    expect(notify).toHaveBeenCalledWith('Enregistré, version précédente gardée');
    expect(text()).toHaveValue(RELECTEUR.body + '\nSois bref.');
  });

  it('a space typed at the end of the name stays; the name put back as it was leaves nothing to save', async () => {
    const { user } = open(daemon(), RELECTEUR.target);
    const name = await screen.findByRole('textbox', { name: 'Nom' });
    await user.type(name, ' ');
    expect(name).toHaveValue('Relecteur ');
    await user.type(name, '{Backspace}');
    expect(saveButton()).toBeNull();
  });

  it('imposing a tool asks for a reason; « Tous les outils » takes both back', async () => {
    const d = daemon();
    const { user } = open(d, RELECTEUR.target);
    await user.click(await screen.findByRole('button', { name: /^Outil/ }));
    const menu = screen.getByRole('dialog', { name: 'Outil' });
    await user.click(within(menu).getByRole('button', { name: 'Codex' }));
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText('Dites pourquoi ce rôle impose ses outils.')).toBeVisible();
    await user.type(within(menu).getByRole('textbox', { name: 'Pourquoi seulement celui-là ?' }), 'besoin du connecteur');
    expect(saveButton()).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Outil/ })).toHaveTextContent('Seulement Codex');
    await user.click(within(menu).getByRole('button', { name: 'Tous les outils' }));
    expect(saveButton()).toBeNull();
    await user.click(within(menu).getByRole('button', { name: 'Codex' }));
    await user.type(within(menu).getByRole('textbox', { name: 'Pourquoi seulement celui-là ?' }), 'connecteur');
    await user.click(saveButton()!);
    expect(d.of('role.save')[0]!.source).toContain('outils: [codex]\nraison: connecteur');
  });

  it('the autonomy, and a model for one tool', async () => {
    const d = daemon();
    const { user } = open(d, TEAMS.target);
    await user.click(await screen.findByRole('button', { name: /^Autonomie/ }));
    await user.click(within(screen.getByRole('dialog', { name: 'Autonomie' })).getByRole('button', { name: /^Demander/ }));
    await user.click(screen.getByRole('button', { name: /^Modèle/ }));
    const menu = screen.getByRole('dialog', { name: 'Modèle' });
    // Only the tools it may run on.
    expect(within(menu).getAllByRole('button')).toHaveLength(1);
    await user.click(within(menu).getByRole('button', { name: /^Codex/ }));
    await user.type(await screen.findByRole('combobox'), 'gpt-9{Enter}');
    expect(screen.getByRole('button', { name: /^Modèle/ })).toHaveTextContent('gpt-9');
    await user.click(saveButton()!);
    expect(d.of('role.save')[0]!.source).toContain('autonomie: demander\nmodeles: { codex: gpt-9 }');
  });

  it('a file that does not read opens on its whole text, with why', async () => {
    const d = daemon();
    const { user } = open(d, BROKEN.target);
    const all = await screen.findByRole('textbox', { name: 'Fichier entier' });
    expect(all).toHaveValue(BROKEN.source);
    expect(screen.getByText(/champ inconnu : « couleur »/)).toBeVisible();
    await user.type(all, 'x');
    expect(saveButton()).toBeDisabled();
    fireEvent.change(all, { target: { value: '---\nlabel: Cassé\nquand: jamais\n---\nTexte.' } });
    await user.click(saveButton()!);
    expect(await screen.findByRole('textbox', { name: 'Quand l’utiliser' })).toHaveValue('jamais');
  });

  it('role and project texts past 5 000 characters: the count, and why it cannot be saved, naming the project', async () => {
    open(daemon(), RELECTEUR.target);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Consignes' }), { target: { value: 'a'.repeat(4950) } });
    const total = 4950 + RULES.body.length + COMPLEMENT.body.length;
    const said = String(total).replace(/(?=\d{3}$)/, ' ');
    expect(screen.getByText(new RegExp(`${said} sur 5 000`))).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(/avec les textes de Ledge/);
    expect(saveButton()).toBeDisabled();
  });

  it('« Là où il change » leads to what a project adds, and adds one', async () => {
    const { user, went } = open(daemon(), RELECTEUR.target);
    const where = await screen.findByRole('region', { name: 'Là où il change' });
    expect(within(where).getByRole('button', { name: /^Ledge/ })).toHaveTextContent('Relis contre le plan');
    await user.click(within(where).getByRole('button', { name: 'Choisir un projet' }));
    expect(screen.getAllByRole('menuitem').map(x => x.textContent)).toEqual(['Payment Service Platform Migration Europe', 'Docs']);
    await user.click(screen.getByRole('menuitem', { name: 'Docs' }));
    expect(went.at(-1)).toEqual({ type: 'settings', section: 'roles', role: { kind: 'complement', role: 'relecteur', project: 'docs' } });
    expect(await screen.findByText('Relecteur, en plus dans Docs')).toBeVisible();
  });

  it('a project’s rules: their page, and an empty one is created', async () => {
    const d = daemon();
    const { user } = open(d, { kind: 'rules', project: 'docs' });
    expect(await screen.findByText('Règles de Docs')).toBeVisible();
    await user.type(text(), 'Écris en français.');
    await user.click(saveButton()!);
    expect(d.of('role.save')[0]).toMatchObject({ target: { kind: 'rules', project: 'docs' }, source: 'Écris en français.', base: null });
  });

  it('a complement keeps its own head, shown when it has one', async () => {
    const d = daemon([RELECTEUR, roleFile(COMPLEMENT.target, { autonomie: 'demander' }, 'Plus.')]);
    const { user } = open(d, COMPLEMENT.target);
    expect(await screen.findByRole('button', { name: /^Autonomie/ })).toHaveTextContent('Demander');
    await user.type(text(), '!');
    await user.click(saveButton()!);
    expect(d.of('role.save')[0]!.source).toBe('---\nautonomie: demander\n---\nPlus.!');
  });

  it('the former versions, and going back to one', async () => {
    const d = daemon(ROLE_FILES, { history: [{ at: '2026-12-29T09:00:00.000Z', by: 'Nova', source: '---\nlabel: Relecteur\nquand: relire\n---\nAvant.' }] });
    const { user } = open(d, RELECTEUR.target);
    await user.click(await screen.findByRole('button', { name: 'Versions précédentes' }));
    const versions = await screen.findByRole('region', { name: 'Versions précédentes' });
    expect(within(versions).getByText(/Nova/)).toBeVisible();
    await user.click(within(versions).getByRole('button', { name: 'Revenir à cette version' }));
    expect(d.of('role.save')[0]).toMatchObject({ source: '---\nlabel: Relecteur\nquand: relire\n---\nAvant.', base: RELECTEUR.fingerprint });
    await waitFor(() => expect(text()).toHaveValue('Avant.'));
  });

  it('going back refused as `stale` says to read the text again', async () => {
    const d = daemon(ROLE_FILES, { history: [{ at: '2026-12-29T09:00:00.000Z', by: 'Nova', source: 'x' }] });
    const { user, notify } = open(d, RELECTEUR.target);
    await user.click(await screen.findByRole('button', { name: 'Versions précédentes' }));
    const back = await screen.findByRole('button', { name: 'Revenir à cette version' });
    d.client.send = (m: ClientMessage) => { if (m.type === 'role.save') queueMicrotask(() => d.push({ type: 'role.result', rid: m.rid, code: 'stale', reason: 'x', current: NEWER })); };
    await user.click(back);
    expect(await screen.findByRole('alert')).toHaveTextContent('Ce texte a changé entre-temps');
    expect(notify).not.toHaveBeenCalled();
  });

  it('a project’s own role keeps its fields while its name is typed again, and says what is missing', async () => {
    const seul = roleFile({ kind: 'complement', role: 'seul', project: COMPLEMENT.target.kind === 'complement' ? COMPLEMENT.target.project : '' }, { label: 'Seul', quand: 'jamais' }, 'x');
    const { user } = open(daemon([...ROLE_FILES, seul]), seul.target);
    const name = await screen.findByRole('textbox', { name: 'Nom' });
    await user.clear(name);
    expect(name).toBeInTheDocument();
    expect(name).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('Donnez un nom à ce rôle.');
    expect(saveButton()).toBeDisabled();
    await user.type(name, 'Seule');
    expect(saveButton()).toBeEnabled();
  });

  it('nothing changes on the page while it is being saved', async () => {
    const d = daemon();
    const { user } = open(d, RELECTEUR.target);
    await user.type(await screen.findByRole('textbox', { name: 'Consignes' }), ' Plus.');
    d.client.send = () => {};
    await user.click(saveButton()!);
    expect(screen.getByRole('button', { name: /^Autonomie/ })).toBeDisabled();
  });

  it('deleting asks first and names the projects whose text goes with it', async () => {
    const d = daemon();
    const { user, went } = open(d, RELECTEUR.target);
    await user.click(await screen.findByRole('button', { name: 'Supprimer' }));
    const ask = screen.getByRole('alertdialog');
    expect(ask).toHaveTextContent('Ledge');
    expect(d.of('role.delete')).toEqual([]);
    await user.click(within(ask).getByRole('button', { name: 'Supprimer' }));
    expect(d.of('role.delete')[0]).toMatchObject({ target: RELECTEUR.target, base: RELECTEUR.fingerprint });
    await waitFor(() => expect(went.at(-1)).toEqual({ type: 'settings', section: 'roles' }));
  });

  it('a role that is not there any more says so', async () => {
    open(daemon(), { kind: 'role', role: 'parti' });
    expect(await screen.findByText('Ce rôle n’existe plus.')).toBeVisible();
  });
});

describe('a new role', () => {
  it('takes its id from its name, accents dropped', () => {
    expect(idFromName('Développeur Rust')).toBe('developpeur-rust');
    expect(idFromName('  Œuvre & Cie !  ')).toBe('oeuvre-cie');
    expect(idFromName('日本')).toBe('');
    expect(idFromName('a'.repeat(39) + ' bc')).toBe('a'.repeat(39));
  });

  it('is written under that id; one already taken is refused', async () => {
    const d = daemon();
    const { user, went } = open(d);
    await user.click(await screen.findByRole('button', { name: 'Nouveau rôle' }));
    const name = await screen.findByRole('textbox', { name: 'Nom' });
    await user.type(name, 'relecteur');
    await user.type(screen.getByRole('textbox', { name: 'Quand l’utiliser' }), 'relire');
    expect(screen.getByRole('alert')).toHaveTextContent('Un rôle « relecteur » existe déjà.');
    expect(saveButton()).toBeDisabled();
    await user.type(name, ' été');
    await user.type(text(), 'Relis.');
    await user.click(saveButton()!);
    expect(d.of('role.save')[0]).toMatchObject({ target: { kind: 'role', role: 'relecteur-ete' }, base: null });
    await waitFor(() => expect(went.at(-1)).toEqual({ type: 'settings', section: 'roles', role: { kind: 'role', role: 'relecteur-ete' } }));
  });
});

describe('changed elsewhere', () => {

  it('without a change here, the page shows the new text', async () => {
    const d = daemon();
    open(d, RELECTEUR.target);
    await screen.findByRole('textbox', { name: 'Consignes' });
    act(() => d.change(NEWER));
    await waitFor(() => expect(text()).toHaveValue('Un autre texte.'));
  });

  it('with changes here nothing is lost: keep mine writes over the new version, reload takes it', async () => {
    const d = daemon();
    const { user } = open(d, RELECTEUR.target);
    await user.type(await screen.findByRole('textbox', { name: 'Consignes' }), ' À moi.');
    act(() => d.change(NEWER));
    expect(await screen.findByText('Ce texte a changé ailleurs pendant que vous l’écriviez.')).toBeVisible();
    expect(text()).toHaveValue(`${RELECTEUR.body} À moi.`);
    await user.click(screen.getByRole('button', { name: 'Garder ma version' }));
    await user.click(saveButton()!);
    expect(d.of('role.save')[0]).toMatchObject({ base: NEWER.fingerprint });
    expect(d.of('role.save')[0]!.source).toContain('À moi.');
  });

  it('« Recharger » takes the new text', async () => {
    const d = daemon();
    const { user } = open(d, RELECTEUR.target);
    await user.type(await screen.findByRole('textbox', { name: 'Consignes' }), ' À moi.');
    act(() => d.change(NEWER));
    await user.click(await screen.findByRole('button', { name: 'Recharger' }));
    expect(text()).toHaveValue('Un autre texte.');
    expect(currentDraft()).toBeNull();
  });

  it('a save refused as `stale` keeps the draft and says the same', async () => {
    const d = daemon();
    const { user } = open(d, RELECTEUR.target);
    await user.type(await screen.findByRole('textbox', { name: 'Consignes' }), ' À moi.');
    // The change is not told: only the refusal says it.
    d.client.send = (m: ClientMessage) => { if (m.type === 'role.save') queueMicrotask(() => d.push({ type: 'role.result', rid: m.rid, code: 'stale', reason: 'x', current: NEWER })); };
    await user.click(saveButton()!);
    expect(await screen.findByText('Ce texte a changé ailleurs pendant que vous l’écriviez.')).toBeVisible();
    expect(text()).toHaveValue(`${RELECTEUR.body} À moi.`);
  });

  it('a file removed by hand: the refused save says so, and « Garder ma version » writes it anew', async () => {
    const d = daemon();
    const { user } = open(d, RELECTEUR.target);
    await user.type(await screen.findByRole('textbox', { name: 'Consignes' }), ' À moi.');
    d.lose(RELECTEUR.target);
    await user.click(saveButton()!);
    expect(await screen.findByText('Ce texte a été supprimé ailleurs pendant que vous l’écriviez.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Garder ma version' }));
    await user.click(saveButton()!);
    await waitFor(() => expect(d.of('role.save').at(-1)).toMatchObject({ base: null }));
  });
});

describe('leaving a changed page, in the app', () => {
  async function app() {
    const env = await boot({ projects: TWO_PROJECTS, daemon: { version: '0.97.0', install: 'npm', systemd: false, roles: true } });
    env.d.onMessage(m => { if (m.type === 'role.list') env.d.push({ type: 'role.result', rid: m.rid, files: ROLE_FILES, deleted: [] }); });
    await env.user.keyboard('{Control>},{/Control}');
    await env.user.click(await screen.findByRole('button', { name: /^Roles/ }));
    await env.user.click(await screen.findByRole('button', { name: /^Relecteur relire/ }));
    await env.user.type(await screen.findByRole('textbox', { name: 'Instructions' }), ' Plus.');
    return env;
  }
  const ask = () => screen.queryByRole('alertdialog');

  it('by the nav: « Cancel » stays, « Don’t save » leaves, once', async () => {
    const { user } = await app();
    const general = screen.getByRole('button', { name: /^General/ });
    await user.click(general);
    await user.click(within(ask()!).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: 'Instructions' })).toHaveValue(`${RELECTEUR.body} Plus.`);
    await user.click(general);
    await user.click(within(ask()!).getByRole('button', { name: 'Don’t save' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'General' })).toBeVisible();
    expect(ask()).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Machines/ }));
    expect(ask()).toBeNull();
  });

  it('by Escape, which goes to the list; and saving first', async () => {
    const { user, d } = await app();
    await user.keyboard('{Escape}');
    await user.click(within(ask()!).getByRole('button', { name: 'Save' }));
    const saved = await waitFor(() => { const m = d.received.find(x => x.type === 'role.save'); expect(m).toBeDefined(); return m as Asked<'role.save'>; });
    act(() => d.push({ type: 'role.result', rid: saved.rid, files: [written(saved.target, saved.source)] }));
    expect(await screen.findByRole('region', { name: /^Everywhere/ })).toBeVisible();
    expect(ask()).toBeNull();
  });

  it('a text that cannot be saved offers no « Save », and says why; a save is sent once', async () => {
    const { user, d } = await app();
    await user.clear(screen.getByRole('textbox', { name: 'Name' }));
    await user.keyboard('{Escape}');
    expect(within(ask()!).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(ask()!).getByText('Give this role a name.')).toBeVisible();
    await user.click(within(ask()!).getByRole('button', { name: 'Cancel' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'R');
    await user.keyboard('{Escape}');
    await user.dblClick(within(ask()!).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(d.received.some(m => m.type === 'role.save')).toBe(true));
    await act(() => new Promise(r => setTimeout(r, 50)));
    expect(d.received.filter(m => m.type === 'role.save')).toHaveLength(1);
  });

  it('by closing the tab; Ctrl+, keeps the page', async () => {
    const { user } = await app();
    await user.keyboard('{Control>},{/Control}');
    expect(ask()).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Instructions' })).toHaveValue(`${RELECTEUR.body} Plus.`);
    act(() => screen.getByRole('textbox', { name: 'Instructions' }).blur());
    await user.keyboard('{Control>}w{/Control}');
    await user.click(within(ask()!).getByRole('button', { name: 'Don’t save' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Instructions' })).toBeNull());
  });

  it('the search finds a role by its name', async () => {
    const { user } = await app();
    await user.keyboard('{Escape}');
    await user.click(within(ask()!).getByRole('button', { name: 'Don’t save' }));
    await user.type(screen.getByRole('searchbox'), 'messager');
    expect(screen.getByRole('button', { name: /^Roles/ })).toHaveTextContent('1');
    expect(await screen.findByRole('button', { name: /^Messager Teams/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Relecteur/ })).toBeNull();
  });
});
