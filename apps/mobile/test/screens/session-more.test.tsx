import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { BROADCAST_SESSIONS_MAX, type PhoneServerMessage, type PhoneSession } from '@ledge/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../src/copy';
import { SessionFoot, Thread } from '../../src/screens/Thread';
import { pending, session } from '../model/fixtures';
import { snapshot } from '../state/helpers';
import { setup } from './setup';

type Daemon = { models?: true; broadcast?: true; sessionClose?: true };
const ctx = (pct: number) => ({ used: pct * 1000, window: 100_000, at: '2026-10-14T10:00:00.000Z' });
const pim = (extra: Partial<PhoneSession> = {}) => session('a', { name: 'Pim', project: 'ledge', branch: 'feat/ide-shell', model: 'opus', effort: 'high', canSwitch: true, context: ctx(62), ...extra });

function opened(sessions: PhoneSession[] = [pim()], daemon: Daemon = { models: true, broadcast: true, sessionClose: true }) {
  const t = setup();
  const m = snapshot(sessions) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  t.deliver({ ...m, daemon: { ...m.daemon!, ...daemon } });
  const view = render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
  act(() => t.deliver({ type: 'session.thread', id: 'a', items: [], cut: [], more: false }));
  return { ...t, view };
}
/** The foot alone, as the terminal draws it; gives what its model calls. */
function footOf(s: PhoneSession, wide = false, then?: PhoneServerMessage) {
  const t = setup();
  const m = snapshot([s]) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
  t.deliver({ ...m, daemon: { ...m.daemon!, models: true } });
  if (then) t.deliver(then);
  const onModel = vi.fn();
  render(<SessionFoot store={t.store} session={s} wide={wide} threshold={0.8} onModel={onModel} />);
  return onModel;
}
const more = () => { fireEvent.click(screen.getByRole('button', { name: 'Plus d’actions pour Pim' })); return within(screen.getByRole('dialog', { name: 'Actions pour Pim' })); };

describe('a session’s head and foot (m2-sessions.html §3, §4)', () => {
  it('the head: back, the tool’s logo, the name, how it stands, « Plus d’actions »; no « Fil · Terminal »', () => {
    opened([pim({ state: 'waiting_permission', pending: pending({ key: 'k' }) })]);
    const head = within(screen.getByRole('banner'));
    expect(head.getByRole('link', { name: 'Retour aux agents' })).toBeInTheDocument();
    expect(head.getByRole('img', { name: 'Claude Code' })).toBeInTheDocument();
    expect(head.getByText('Pim')).toBeInTheDocument();
    expect(head.getByText('T’attend')).toHaveClass('text-primary');
    expect(head.getByRole('button', { name: 'Plus d’actions pour Pim' })).toBeInTheDocument();
    expect(head.queryByRole('navigation')).toBeNull();
  });

  describe('an ended session says when, under its name', () => {
    afterEach(() => setLang('fr'));
    it.each([['fr', /^Terminée à \d\d:\d\d$/], ['en', /^Ended at \d\d:\d\d$/]] as const)('in %s', (lang, end) => {
      setLang(lang);
      opened([pim({ state: 'exited', exitedAt: new Date().toISOString() })]);
      expect(within(screen.getByRole('banner')).getByText(end)).toBeInTheDocument();
    });

    // At 390 px the end time only fits with the 36 px of the app's margins: the head reaches the screen's edges, as `.dhead`
    // does on the mockup (review-qa e4f08d08).
    it('the head reaches the screen’s edges, as its foot does', () => {
      opened([pim({ state: 'exited', exitedAt: new Date().toISOString() })]);
      expect(screen.getByRole('banner')).toHaveClass('bleed');
    });

  });

});

describe('the foot under a terminal (§4)', () => {
  it('the foot: the model that opens « Modèle et effort », the context (amber past « Contexte max »), the branch', () => {
    const onModel = footOf(pim({ context: ctx(84) }));
    const foot = screen.getByRole('contentinfo', { name: 'État de Pim' });
    expect(foot).toHaveTextContent('Opus');
    expect(within(foot).getByRole('img', { name: 'Contexte restant : 16 %' })).toHaveClass('text-attention');
    expect(foot).toHaveTextContent('feat/ide-shell');
    fireEvent.click(within(foot).getByRole('button', { name: /Modèle et effort :/ }));
    expect(onModel).toHaveBeenCalledOnce();
  });

  it('a folder without Git shows the folder; a model the phone cannot change is not a button; no MR/PR', () => {
    footOf(pim({ branch: undefined, canSwitch: undefined, context: ctx(21) }));
    const foot = screen.getByRole('contentinfo', { name: 'État de Pim' });
    expect(within(foot).getByLabelText('Dossier ledge')).toBeInTheDocument();
    expect(within(foot).queryByRole('button')).toBeNull();
    expect(within(foot).getByRole('img', { name: 'Contexte restant : 79 %' })).not.toHaveClass('text-attention');
  });

  it('a tablet on its side adds the tokens, the project and the tool’s limit', () => {
    const now = Date.now();
    footOf(pim({ context: { at: new Date(now).toISOString(), used: 620_000, window: 1_000_000 } }), true, { type: 'usage.state', harnesses: [{ harness: 'claude', status: 'ok', readAt: new Date(now).toISOString(), windows: [{ kind: 'five_hour', pct: 84, resetsAt: new Date(now + 3_600_000).toISOString() }] }], prefs: { alert: 0.8 } });
    const foot = screen.getByRole('contentinfo', { name: 'État de Pim' });
    expect(foot).toHaveTextContent('· 620k / 1M');
    expect(foot).toHaveTextContent('feat/ide-shellledge');
    expect(foot).toHaveTextContent('Claude 5 h 84 %');
    expect(screen.getByText('84 %', { selector: 'b' })).toHaveClass('text-attention');
  });
});

describe('« Plus d’actions » (m2-sessions.html §5)', () => {
  it('a working session: its terminal, Modèle et effort, Interrompre, Écrire au groupe, then Fermer; no Redémarrer', () => {
    opened([pim({ state: 'working' }), session('b', { name: 'Ida', project: 'ledge' })]);
    const sheet = more();
    expect(sheet.getAllByRole('button').map(b => b.textContent)).toEqual([
      'Ouvrir le terminal de Pim', 'Modèle et effortOpus · Élevé', 'Interrompre Pim', 'Écrire au groupe ledge', 'Fermer Pim'
    ]);
    expect(sheet.getByText('Interrompre n’annule pas les actions déjà effectuées.')).toBeInTheDocument();
    expect(sheet.queryByText(/Redémarrer/)).toBeNull();
  });

  it('Interrompre goes once, then says it went; off with its reason when the agent does not work', () => {
    const t = opened([pim({ state: 'working' })]);
    fireEvent.click(more().getByRole('button', { name: 'Interrompre Pim' }));
    expect(t.of('session.interrupt')).toMatchObject([{ id: 'a' }]);
    act(() => t.deliver({ type: 'operation.result', op: t.of('session.interrupt')[0]!.op, status: 'applied' }));
    expect(screen.getByRole('button', { name: 'Interruption transmise' })).toBeDisabled();
    t.view.unmount();
    opened([pim({ state: 'idle' })]);
    const idle = more().getByRole('button', { name: /Interrompre Pim/ });
    expect(idle).toBeDisabled();
    expect(idle).toHaveTextContent('L’agent ne travaille pas.');
  });

  it('Modèle et effort off says why: an older PC, a session started outside Ledge, an ended one (Q71)', () => {
    const cases: [PhoneSession, Daemon, string][] = [
      [pim(), { sessionClose: true }, 'Le changer depuis le téléphone arrive avec une prochaine version de Ledge sur le PC.'],
      [pim({ canSwitch: undefined, readOnly: true }), { models: true }, 'Démarrée hors de Ledge : change-le dans son terminal.'],
      [pim({ canSwitch: undefined, state: 'exited' }), { models: true }, 'La session est terminée.']
    ];
    for (const [s, d, why] of cases) {
      const t = opened([s], d);
      const row = more().getByRole('button', { name: /Modèle et effort/ });
      expect(row).toBeDisabled();
      expect(row).toHaveTextContent(why);
      t.view.unmount();
    }
  });

  it('Fermer is not there for an ended session nor from an older PC', () => {
    for (const [s, d] of [[pim({ state: 'exited' }), { models: true, sessionClose: true }], [pim(), { models: true }]] as const) {
      const t = opened([s], d);
      expect(more().queryByRole('button', { name: 'Fermer Pim' })).toBeNull();
      t.view.unmount();
    }
  });
});

describe('« Écrire au groupe » from the sheet', () => {
  const group = (extra: PhoneSession[] = [session('c', { name: 'Zoé', project: 'ledge' }), session('b', { name: 'Ada', project: 'relay' })], d: Daemon = { broadcast: true }) =>
    opened([pim(), ...extra], d);

  it('a PC that does not take a broadcast, or a session alone in its group: no line', () => {
    const t = group(undefined, {});
    expect(more().queryByRole('button', { name: /Écrire au groupe/ })).toBeNull();
    t.view.unmount();
    group([session('b', { name: 'Ada', project: 'relay' }), session('c', { name: 'Zoé', project: 'ledge', state: 'exited' })]);
    expect(more().queryByRole('button', { name: /Écrire au groupe/ })).toBeNull();
  });

  it('writes to the live sessions of its project, and says who got it and who did not', async () => {
    const t = group([session('c', { name: 'Zoé', project: 'ledge' }), session('d', { name: 'Lou', project: 'ledge', state: 'exited' }), session('b', { name: 'Ada', project: 'relay' })]);
    const sheet = more();
    fireEvent.click(sheet.getByRole('button', { name: 'Écrire au groupe ledge' }));
    expect(sheet.getByRole('button', { name: 'Envoyer' })).toBeDisabled();
    fireEvent.change(sheet.getByRole('textbox'), { target: { value: 'Pause café' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Envoyer' }));
    const [m] = t.of('session.broadcast');
    expect(m).toMatchObject({ sessions: ['a', 'c'], text: 'Pause café' });
    await act(async () => { t.deliver({ type: 'operation.result', op: m!.op, status: 'applied', sent: ['Pim'], refused: [{ name: 'Zoé', reason: "Zoé s'est terminée" }] }); });
    expect(await screen.findByText(/Envoyé à Pim/)).toBeInTheDocument();
    expect(screen.getByText(/Zoé s'est terminée/)).toBeInTheDocument();
  });

  it('a seat writes to its rig; more than one broadcast takes is refused in words, nothing sent', () => {
    const seat = (id: string) => session(id, { name: id.toUpperCase(), project: 'ledge', rig: { name: 'ledge-dev', role: 'dev' } });
    const t = setup();
    const m = snapshot([{ ...pim(), rig: { name: 'ledge-dev', role: 'lead' } }, ...Array.from({ length: BROADCAST_SESSIONS_MAX }, (_, i) => seat(`s${i}`))]) as Extract<PhoneServerMessage, { type: 'snapshot' }>;
    t.deliver({ ...m, daemon: { ...m.daemon!, broadcast: true } });
    render(<Thread store={t.store} sessionId="a" storage={t.storage} />);
    const sheet = more();
    fireEvent.click(sheet.getByRole('button', { name: 'Écrire au groupe Rig ledge-dev' }));
    fireEvent.change(sheet.getByRole('textbox'), { target: { value: 'Salut' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Envoyer' }));
    expect(t.of('session.broadcast')).toEqual([]);
    expect(sheet.getByRole('status')).toHaveTextContent(`${BROADCAST_SESSIONS_MAX + 1} sessions dans ce groupe, ${BROADCAST_SESSIONS_MAX} au plus`);
  });

  it('« Annuler » gives the menu back and sends nothing', () => {
    const t = group();
    const sheet = more();
    fireEvent.click(sheet.getByRole('button', { name: 'Écrire au groupe ledge' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Annuler' }));
    expect(sheet.queryByRole('textbox')).toBeNull();
    expect(sheet.getByRole('button', { name: 'Écrire au groupe ledge' })).toBeInTheDocument();
    expect(t.of('session.broadcast')).toEqual([]);
  });
});
