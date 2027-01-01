import { describe, expect, it, vi } from 'vitest';

const tick = () => new Promise(r => setTimeout(r, 20));
const go = async (hash: string) => { globalThis.location.hash = hash; await tick(); };

describe('« Retour »', () => {
  it('a page of Réglages reloaded goes back to the list, and the list to the screen Réglages was opened over', async () => {
    globalThis.history.replaceState(null, '', '#/sessions');
    const listen = vi.spyOn(globalThis, 'addEventListener');
    /** A page gone: what it saw is forgotten and it listens no more; the history's entries stay. */
    const unload = () => {
      for (const [type, fn] of listen.mock.calls) globalThis.removeEventListener(type, fn as EventListener);
      listen.mockClear();
      vi.resetModules();
    };
    await import('../src/router');
    await go('#/connection');
    await go('#/connection/appearance');
    unload();
    const { goBack } = await import('../src/router');
    goBack({ name: 'connection' });
    await tick();
    expect(globalThis.location.hash).toBe('#/connection');
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/sessions');
    unload();
    listen.mockRestore();
  });

  it('opened from outside goes to the fallback in place; from the parent screen, one step back', async () => {
    // A notification opened the app on a thread: no screen of the app before it.
    globalThis.history.replaceState(null, '', '#/thread/s1');
    const { backTarget, goBack } = await import('../src/router');
    expect(backTarget({ name: 'sessions' })).toEqual({ route: { name: 'sessions' }, known: false, inApp: false });
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/sessions');
    // Replaced, not pushed: Sessions is still the first screen.
    expect(backTarget({ name: 'sessions' }).inApp).toBe(false);

    // Opened from its parent, one step back: Sessions → a request.
    await go('#/request/s1/k1');
    expect(backTarget({ name: 'sessions' })).toEqual({ route: { name: 'sessions' }, known: true, inApp: true });
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/sessions');
  });

  it('never leaves the tab: a thread found again after another tab goes back to the Sessions list', async () => {
    const { backTarget, goBack } = await import('../src/router');
    await go('#/sessions');
    await go('#/thread/s1');
    await go('#/rigs');
    await go('#/thread/s1');
    expect(backTarget({ name: 'sessions' })).toEqual({ route: { name: 'sessions' }, known: false, inApp: false });
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/sessions');

    // The same from Rigs: a rig found again after Sessions goes back to the rigs.
    await go('#/rigs/r1');
    goBack({ name: 'rigs' });
    await tick();
    expect(globalThis.location.hash).toBe('#/rigs');
  });

  it('a session goes back to the list whatever was looked at in between: its terminal, Réglages, another thread', async () => {
    const { goBack } = await import('../src/router');
    for (const between of ['#/terminal/s1', '#/connection', '#/thread/s2']) {
      await go('#/sessions');
      await go('#/thread/s1');
      await go(between);
      await go('#/thread/s1');
      goBack({ name: 'sessions' });
      await tick();
      expect(globalThis.location.hash).toBe('#/sessions');
    }
  });

  it('Réglages goes back to the screen it was opened from, in any tab', async () => {
    const { goBack } = await import('../src/router');
    await go('#/rigs/r1');
    await go('#/connection');
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/rigs/r1');
  });

  it('always leads to the parent screen, not to the one the user came from', async () => {
    const { goBack } = await import('../src/router');
    const cases = [
      ['#/thread/s1', '#/request/s1/k1', { name: 'sessions' }, '#/sessions'],
      ['#/kernel', '#/rigs/r1', { name: 'rigs' }, '#/rigs'],
      ['#/max/g1', '#/max/g2', { name: 'max' }, '#/max']
    ] as const;
    for (const [from, at, parent, to] of cases) {
      await go(from);
      await go(at);
      goBack(parent);
      await tick();
      expect(globalThis.location.hash).toBe(to);
    }
  });

  it('« Connexion et sécurité » opened straight from a screen goes back to it; opened from Réglages, or as a link, to Réglages', async () => {
    const { backTarget, goBack } = await import('../src/router');
    await go('#/new');
    await go('#/connection/link');
    goBack({ name: 'connection' });
    await tick();
    expect(globalThis.location.hash).toBe('#/new');
    await go('#/connection');
    await go('#/connection/link');
    expect(backTarget({ name: 'connection' })).toEqual({ route: { name: 'connection' }, known: true, inApp: true });
    await go('#/new');
    await go('#/connection/projects');
    expect(backTarget({ name: 'connection' })).toEqual({ route: { name: 'connection' }, known: false, inApp: false });
  });

  it('Usage goes back to Réglages, then Réglages to the screen it was opened over', async () => {
    const { goBack } = await import('../src/router');
    await go('#/thread/s1');
    await go('#/connection/link');
    await go('#/connection/usage');
    goBack({ name: 'connection' });
    await tick();
    expect(globalThis.location.hash).toBe('#/connection');
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/thread/s1');
  });
});

describe('« Retour » from what a mission or the teams opened', () => {
  it('an agent\'s session goes back to the mission\'s Agents tab, its terminal and its request too, even after a reload', async () => {
    const { backTarget, goBack, openedFrom } = await import('../src/router');
    await go('#/rigs');
    await go('#/mission/card%201/agents');
    await go('#/thread/s1');
    expect(backTarget({ name: 'sessions' })).toMatchObject({ route: { name: 'mission', id: 'card 1', tab: 'agents' }, inApp: true });
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/mission/card%201/agents');
    await go('#/thread/s1');
    await go('#/terminal/s1');
    expect(openedFrom()).toEqual({ name: 'mission', id: 'card 1', tab: 'agents' });
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/mission/card%201/agents');
    // The entry carries it: a page loaded again on the thread still knows.
    await go('#/thread/s1');
    expect((globalThis.history.state as { up?: string }).up).toBe('#/mission/card%201/agents');
  });

  it('another session, or the same one opened from Agents, goes back to Agents', async () => {
    const { goBack } = await import('../src/router');
    await go('#/mission/c1/agents');
    await go('#/thread/s1');
    await go('#/thread/s2');
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/sessions');
    await go('#/thread/s1');
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/sessions');
  });

  it('a rig opened from the teams goes back to them', async () => {
    const { goBack } = await import('../src/router');
    await go('#/teams');
    await go('#/rigs/r1');
    goBack({ name: 'rigs' });
    await tick();
    expect(globalThis.location.hash).toBe('#/teams');
  });

  it('a tablet\'s panel address opened on a phone becomes the session, its way back kept', async () => {
    const { replaceRoute, goBack } = await import('../src/router');
    await go('#/mission/c1/agents/s1');
    replaceRoute({ name: 'thread', sessionId: 's1' });
    await tick();
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/mission/c1/agents');
  });
});

describe('« Retour » from the Atelier, and each tab on its own', () => {
  it('an agent opened from the map goes back to the map, from its terminal and its request too', async () => {
    const { backTarget, goBack } = await import('../src/router');
    for (const deeper of [null, '#/terminal/s1', '#/request/s1/k1']) {
      await go('#/sessions');
      await go('#/atelier');
      await go('#/thread/s1');
      expect(backTarget({ name: 'sessions' })).toMatchObject({ route: { name: 'atelier' }, inApp: true });
      if (deeper) await go(deeper);
      goBack({ name: 'sessions' });
      await tick();
      expect(globalThis.location.hash).toBe('#/atelier');
    }
  });

  it('a chat beside the map, on a screen turned upright, becomes the session, its way back kept', async () => {
    const { replaceRoute, goBack } = await import('../src/router');
    await go('#/atelier/s1');
    replaceRoute({ name: 'thread', sessionId: 's1' });
    await tick();
    goBack({ name: 'sessions' });
    await tick();
    expect(globalThis.location.hash).toBe('#/atelier');
  });

  it('a session belongs to the tab it was opened from: Agents finds its own screen again, and so does OpenRig', async () => {
    const { openTab, openedFrom, parseRoute } = await import('../src/router');
    const { forgetTabs, remember, tabHref, tabOfScreen, tabUp } = await import('../src/shell/tabs');
    forgetTabs();
    const see = () => remember(parseRoute(globalThis.location.hash));
    const tap = async (t: 'sessions' | 'rigs' | 'atelier') => { openTab(tabHref(t), tabUp(t)); await tick(); see(); };
    for (const at of ['#/sessions', '#/thread/s9', '#/atelier', '#/thread/s1']) { await go(at); see(); }
    expect(tabOfScreen(parseRoute('#/thread/s1'))).toBe('atelier');
    expect(tabHref('sessions')).toBe('#/thread/s9');
    expect(tabHref('atelier')).toBe('#/atelier');
    // From the map, by its tab: the session Agents was left on goes back to Agents, not to the map.
    await tap('atelier');
    await tap('sessions');
    expect(globalThis.location.hash).toBe('#/thread/s9');
    expect(openedFrom()).toBeNull();
    // A mission's agent is found again under OpenRig, still on its way back to the mission.
    for (const at of ['#/mission/c1/agents', '#/thread/s1']) { await go(at); see(); }
    expect(tabHref('sessions')).toBe('#/thread/s9');
    await tap('sessions');
    await tap('rigs');
    expect(globalThis.location.hash).toBe('#/thread/s1');
    expect(openedFrom()).toEqual({ name: 'mission', id: 'c1', tab: 'agents' });
  });

  it('a tab already on its address leaves nothing behind for the next screen', async () => {
    const { openTab, openedFrom } = await import('../src/router');
    await go('#/atelier');
    openTab('#/atelier');
    await tick();
    await go('#/thread/s1');
    expect(openedFrom()).toEqual({ name: 'atelier' });
  });
});
