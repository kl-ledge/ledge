import { describe, expect, it } from 'vitest';

const tick = () => new Promise(r => setTimeout(r, 20));
const go = async (hash: string) => { globalThis.location.hash = hash; await tick(); };

describe('« Retour »', () => {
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
      ['#/thread/s1', '#/prs/p1', { name: 'prs' }, '#/prs'],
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
