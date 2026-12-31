import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WebSocket from 'ws';
import { createMockDaemon, fakeSession } from '@ledge/fleet/test/mockDaemon';
import { createDesktopFleet } from '../../src/fleet/useFleet';
import { App } from '../../src/App';
import { loadWorkspace } from '../../src/session/lazy';
import { loadSettings } from '../../src/settings/lazy';
import { loadIde } from '../../src/ide/lazy';
import { loadComposer } from '../../src/launch/lazy';
import { PROJECTS } from '../helpers';
import { empty, open, serialize, type Workspace } from '../../src/workspace/model';
import { SETTINGS_TAB, WORKSPACE_KEY } from '../../src/workspace/store';

/** « Chercher un réglage » with Settings beside another group: only a link to a section clears it. */
type Daemon = Awaited<ReturnType<typeof createMockDaemon>>;
const daemons: Daemon[] = [];
beforeEach(() => { localStorage.clear(); localStorage.setItem('desktop.lang', 'fr'); });
afterEach(async () => { cleanup(); for (const d of daemons.splice(0)) await d.close(); localStorage.clear(); });

async function mount({ layout }: { layout?: Workspace } = {}) {
  await Promise.all([loadWorkspace(), loadSettings(), loadIde(), loadComposer()]);
  if (layout) localStorage.setItem(WORKSPACE_KEY, JSON.stringify(serialize(layout)));
  const d = await createMockDaemon(); daemons.push(d);
  d.options.autoLaunch = true;
  d.machines([{ id: 'local', label: 'Local' }]);
  d.projects(PROJECTS);
  d.upsert(fakeSession('otto', { name: 'Otto', cwd: '/w/ledge', state: 'working' }));
  d.upsert(fakeSession('nova', { name: 'Nova', cwd: '/w/ledge', state: 'working' }));
  d.thread('otto', []); d.thread('nova', []);
  render(<App client={createDesktopFleet({ url: d.url, WebSocketImpl: WebSocket })} />);
  const side = within(await screen.findByRole('complementary', { name: 'Barre latérale' }));
  await side.findByRole('button', { name: /^Otto/ });
  return { d, side, user: userEvent.setup() };
}

const field = () => screen.getByRole('searchbox', { name: 'Chercher un réglage' });

describe('the search of a Settings tab beside a session', () => {
  it('stays when the other group takes the focus, and when Settings takes it back; Ctrl+, clears it', async () => {
    const { user } = await mount({ layout: open(open(empty(), { kind: 'session', ref: 'local:otto' }), SETTINGS_TAB, 'right') });
    await waitFor(() => expect(field()).toBeVisible());
    await user.type(field(), 'volume');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sons');
    const [session, settings] = [...document.querySelectorAll<HTMLElement>('.ide-dock .dv-groupview')];
    await user.click(session!.querySelector<HTMLElement>('textarea, [role="tab"]')!);
    await waitFor(() => expect(session).toHaveClass('dv-active-group'));
    expect(field()).toHaveValue('volume');
    await user.click(field());
    await waitFor(() => expect(settings).toHaveClass('dv-active-group'));
    expect(field()).toHaveValue('volume');
    await user.keyboard('{Control>},{/Control}');
    await waitFor(() => expect(field()).toHaveValue(''));
  });
});
