// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { applyPack, backdropOf, iconOf, mascotOf, movingOf, packAnimations, packPalette, packProps, setPack, type Pack } from '../src/pack';
import { DEFAULT_PALETTE } from '../src/skin';
import { Bot } from '../src/bots/Bot';
import { ProviderLogo } from '../src/logos/ProviderLogo';

const url = (n: string) => `blob:http://localhost/${n}`;
const pack: Pack = {
  id: 'ocean', name: 'Ocean', palette: { dark: { base: '#14222e', coral: '#4fc3d9' } },
  mascots: { claude: [{ rest: url('a') }, { rest: url('b'), working: url('b-on'), backdrop: url('deep') }], codex: { rest: url('c') } },
  icons: { claude: url('icon') }, surfaces: { terminal: url('term') }, atelier: { floor: url('floor'), chairs: false, ink: '#112233', props: [url('p'), 'lost.png'] }
};
const root = document.documentElement;
afterEach(() => { cleanup(); act(() => setPack(null)); applyPack(null, 'dark'); });

describe('a pack', () => {
  it('draws only the images this app made a URL for', () => {
    for (const v of ['lost.png', 'https://example.com/x.png', 'data:image/svg+xml,<svg/>', 'blob:x") , url("https://example.com/']) expect(iconOf({ ...pack, icons: { claude: v } }, 'claude')).toBeNull();
    expect(iconOf(pack, 'claude')).toBe(url('icon'));
    expect(packProps(pack)).toEqual([url('p')]);
  });

  it('gives an agent the same mascot every time, and its working image only when it has one', () => {
    const seeds = Array.from({ length: 20 }, (_, i) => `agent-${i}`);
    const rest = seeds.map(s => mascotOf(pack, 'claude', s, false));
    expect(new Set(rest)).toEqual(new Set([url('a'), url('b')]));
    expect(seeds.map(s => mascotOf(pack, 'claude', s, false))).toEqual(rest);
    const second = seeds[rest.indexOf(url('b'))]!, first = seeds[rest.indexOf(url('a'))]!;
    expect(mascotOf(pack, 'claude', second, true)).toBe(url('b-on'));
    expect(mascotOf(pack, 'claude', first, true)).toBe(url('a'));
    expect(backdropOf(pack, 'claude', second)).toEqual({ '--pack-thread': `url("${url('deep')}")`, '--pack-terminal': `url("${url('deep')}")` });
    expect(backdropOf(pack, 'claude', first)).toBeUndefined();
    expect(mascotOf(pack, 'cursor', 'x', false)).toBeNull();
  });

  describe('its animations', () => {
    const effect = (image: string) => ({ image, frames: 12 });
    const animated = (animations: NonNullable<Pack['atelier']>['animations']): Pack => ({ ...pack, atelier: { animations } });
    it('an image that did not come gives no effect', () => {
      const p = animated({ arrive: { moves: 'walk', duration: 900, effect: effect('leaves.webp') }, connect: { effect: effect(url('fly')), line: '#ffe08a' } });
      expect(packAnimations(p)).toEqual({ arrive: { moves: 'walk', duration: 900 }, connect: { effect: effect(url('fly')), line: '#ffe08a' } });
    });
    it('has none without a pack, or in one that describes none', () => {
      expect(packAnimations(null)).toBeNull();
      expect(packAnimations(pack)).toBeNull();
    });
    it('lets no other colour than #rrggbb out', () => { expect(packAnimations(animated({ connect: { line: 'red;}' } }))).toEqual({ connect: {} }); });
    it("the moving image is the agent's own mascot's, and only one that came", () => {
      const p: Pack = { ...pack, mascots: { claude: { rest: url('a'), moving: url('walk') }, codex: { rest: url('c'), moving: 'lost.png' }, omp: { rest: url('o') } } };
      expect((['claude', 'codex', 'omp', 'agy'] as const).map(tool => movingOf(p, tool, 'x'))).toEqual([url('walk'), null, null, null]);
    });
  });

  it('paints its scenery in the theme it has colours for, its mascots in both, and leaves nothing behind', () => {
    applyPack(pack, 'dark');
    for (const a of ['data-pack', 'data-pack-mascots', 'data-pack-backdrops', 'data-pack-terminal', 'data-pack-floor']) expect(root).toHaveAttribute(a);
    expect(root.style.getPropertyValue('--pack-floor')).toBe(`url("${url('floor')}")`);
    // `ink`, `walls` and `chairs` are still accepted, and have no effect.
    for (const a of ['data-pack-no-walls', 'data-pack-no-chairs']) expect(root).not.toHaveAttribute(a);
    expect(root.style.getPropertyValue('--pack-ink')).toBe('');
    applyPack(pack, 'light');
    expect(root.getAttributeNames().filter(n => n.startsWith('data-pack'))).toEqual(['data-pack-mascots']);
    applyPack(null, 'light');
    expect(root.getAttributeNames().filter(n => n.startsWith('data-pack'))).toEqual([]);
    expect(root.style.cssText).not.toContain('--pack-');
  });

  it('keeps the shipped colours of a theme it says nothing of', () => {
    const p = packPalette(pack, DEFAULT_PALETTE);
    expect(p.dark).toMatchObject({ base: '#14222e', coral: '#4fc3d9' });
    expect(p.light).toEqual(DEFAULT_PALETTE.light);
    expect(packPalette(null, DEFAULT_PALETTE)).toBe(DEFAULT_PALETTE);
  });

  it('is worn by the mascots and the logos on screen, and taken off them', () => {
    const { container } = render(<><Bot tool="codex" state="idle" pose={1} size={96} theme="dark" seed="x" frozen /><ProviderLogo provider="anthropic" /></>);
    expect(container.querySelector('image, img')).toBeNull();
    act(() => setPack(pack));
    expect(container.querySelector('.bot image, svg image')).toHaveAttribute('href', url('c'));
    expect(container.querySelector('img.pack-icon')).toHaveAttribute('src', url('icon'));
    act(() => setPack(null));
    expect(container.querySelector('image, img')).toBeNull();
  });
});
