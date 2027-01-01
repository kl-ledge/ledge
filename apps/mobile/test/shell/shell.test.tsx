import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { copy } from '../../src/copy';
import { LinkStrip, Rail, ShellProvider, TabBar, TabPage, hostName, lookOf, type ShellLink } from '../../src/shell/Shell';
import { forgetTabs, remember, badgeOf, rigsBadge, tabHref, tabOf } from '../../src/shell/tabs';

const link = (over: Partial<ShellLink> = {}): ShellLink => ({ pc: 'WSL', look: 'online', reach: 'pc_online', since: '14:02', retry: () => {}, ...over });

afterEach(() => forgetTabs());

describe('the shell (m0-socle.html)', () => {
  it('tells how the PC looks from the link', () => {
    expect(lookOf(true, true, 'pc_offline')).toBe('online');
    expect(lookOf(false, true, 'pc_offline')).toBe('offline');
    expect(lookOf(false, false, 'relay_unreachable')).toBe('offline');
    expect(lookOf(false, true, 'connecting')).toBe('reconnecting');
    expect(lookOf(false, false, 'connecting')).toBe('loading');
  });

  it('cuts a long PC name at 14 characters', () => {
    expect(hostName('WSL')).toBe('WSL');
    expect(hostName('DESKTOP-7H2K9QXLM')).toBe('DESKTOP-7H2K9…');
    expect(hostName('DESKTOP-7H2K9QXLM')).toHaveLength(14);
    expect(hostName(null)).toBe(copy.host.unknown);
  });

  it('a badge: nothing at zero, « 99+ » past 99; OpenRig counts its open asks, not its news', () => {
    expect([badgeOf(0), badgeOf(5), badgeOf(120)]).toEqual([null, '5', '99+']);
    expect(rigsBadge([])).toBeNull();
    expect(rigsBadge([{ kind: 'decision' }, { kind: 'parked' }, { kind: 'update' }])).toBe('2');
  });

  it('shows the three tabs in order, the one given lit, with its badge (#40 D6, card 7)', () => {
    render(<TabBar route={{ name: 'sessions' }} active="sessions" badges={{ sessions: '2', rigs: '1' }} />);
    const nav = screen.getByRole('navigation', { name: copy.nav.label });
    const tabs = within(nav).getAllByRole('link');
    expect(tabs.map(t => t.textContent?.replace(/\d+$/, ''))).toEqual([copy.nav.sessions, copy.nav.atelier, copy.nav.rigs]);
    expect(tabs[0]).toHaveAttribute('aria-current', 'page');
    expect(tabs.map(t => t.querySelector('[data-badge]')?.textContent)).toEqual(['2', undefined, '1']);
    expect(tabs[0]).toHaveAccessibleName('Agents, 2 en attente de toi');
    expect(tabs[1]).not.toHaveAttribute('aria-current');
  });

  it('leads each tab back to the screen it was left on', () => {
    expect(tabHref('sessions')).toBe('#/sessions');
    remember({ name: 'thread', sessionId: 's1' });
    expect(tabOf({ name: 'thread', sessionId: 's1' })).toBe('sessions');
    expect(tabHref('sessions')).toBe('#/thread/s1');
    expect(tabOf({ name: 'request', sessionId: 's1', key: 'k' })).toBe('sessions');
    expect(tabOf({ name: 'ask', id: 'q1' })).toBe('rigs');
    expect(tabHref('rigs')).toBe('#/rigs');
  });

  it('the rail: the same three tabs, Réglages apart at the bottom; its dot says why in its name', () => {
    const { rerender } = render(<Rail route={{ name: 'rigs' }} active="rigs" badges={{}} />);
    const names = () => within(screen.getByRole('navigation')).getAllByRole('link').map(a => a.textContent);
    expect(names()).toEqual([copy.nav.sessions, copy.nav.atelier, copy.nav.rigs, copy.nav.settings]);
    expect(screen.getByRole('link', { name: copy.nav.rigs })).toHaveAttribute('aria-current', 'page');
    expect(document.querySelector('[data-settings-dot]')).toBeNull();
    rerender(<ShellProvider value={link({ settingsWhy: ['une routine t’attend'] })}><Rail route={{ name: 'connection' }} active="settings" badges={{}} /></ShellProvider>);
    expect(screen.getByRole('link', { name: 'Réglages · une routine t’attend' })).toHaveAttribute('aria-current', 'page');
    expect(document.querySelector('[data-settings-dot]')).not.toBeNull();
  });


  it('shows no banner while the PC answers', () => {
    render(<ShellProvider value={link()}><LinkStrip /></ShellProvider>);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says the PC does not answer, since when, and retries at once', () => {
    let asked = 0;
    render(<ShellProvider value={link({ look: 'offline', reach: 'pc_offline', retry: () => { asked++; } })}><LinkStrip /></ShellProvider>);
    const strip = screen.getByRole('status');
    expect(strip).toHaveAttribute('data-strip', 'pc');
    expect(within(strip).getByText(copy.offline.title('WSL'))).toBeInTheDocument();
    expect(within(strip).getByText(copy.offline.body('14:02'))).toBeInTheDocument();
    fireEvent.click(within(strip).getByRole('button', { name: copy.offline.retry }));
    expect(asked).toBe(1);
  });

  it('says the relay is out of reach when the phone cannot reach it', () => {
    render(<ShellProvider value={link({ look: 'offline', reach: 'relay_unreachable' })}><LinkStrip /></ShellProvider>);
    expect(screen.getByRole('status')).toHaveAttribute('data-strip', 'relay');
    expect(screen.getByText(copy.compare.relayTitle)).toBeInTheDocument();
  });

  it('outlines the content while the PC\'s first state comes', () => {
    const { container } = render(<ShellProvider value={link({ look: 'loading', reach: 'connecting' })}><TabPage title="À toi"><p>contenu</p></TabPage></ShellProvider>);
    expect(screen.getByText(copy.link.connecting('WSL'))).toBeInTheDocument();
    expect(screen.queryByText('contenu')).not.toBeInTheDocument();
    expect(container.querySelector('[data-loading]')).not.toBeNull();
  });
});
