import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_ISLAND_PREFS } from '@ledge/protocol';
import { boot, closeDaemons, TWO_PROJECTS } from './helpers';
import { fr } from '../src/i18n/fr';
import { en } from '../src/i18n/en';
import { SECTIONS, type SectionId } from '../src/nav/state';
import { countsOf, foundIn, matches, plain, settingsIndex } from '../src/settings/search';

// « Chercher un réglage » (docs/mockups/roles/refonte.html, tab 1; spec §5.5): the nav and the open page keep what matches.
beforeEach(() => localStorage.clear());
afterEach(async () => { cleanup(); await closeDaemons(); });

describe('matching', () => {
  it('ignores case, accents and the shape of the apostrophe, in the query and in the text', () => {
    expect(plain('Échelle de l’Île')).toBe("echelle de l'ile");
    expect(matches('échelle', 'Echelle de l’interface')).toBe(true);
    expect(matches("L'INTERFACE", 'Échelle de l’interface')).toBe(true);
    expect(matches('windows', 'Échelle', 'Auto suit Windows.')).toBe(true);
    expect(matches('son', 'Échelle')).toBe(false);
  });

  it('gives the place of the match in the text as it is written', () => {
    expect(foundIn('ile', 'Afficher l’île')).toEqual([11, 14]);
    expect(foundIn('zzz', 'Afficher l’île')).toBeNull();
    // A letter written as two characters (a decomposed accent) is marked whole.
    expect(foundIn('e', 'e\u0301t')).toEqual([0, 2]);
  });

  it('« limite » finds General and Workspace, a card’s title bringing all its rows', () => {
    const counts = countsOf('limite', settingsIndex(fr), {});
    expect(counts.general).toBe(3);
    expect(counts.workspace).toBeGreaterThan(0);
    expect(counts.sounds).toBe(0);
  });

  it('a setting that is not offered here is not counted', () => {
    expect(countsOf('comptes lus', settingsIndex(fr), {}).general).toBe(1);
    expect(countsOf('comptes lus', settingsIndex(fr), { general: [fr.settings.general.accounts] }).general).toBe(0);
  });
});

const nav = () => within(screen.getByRole('navigation', { name: 'Settings sections' }));
const listed = () => nav().queryAllByRole('button').map(b => b.textContent);
const field = () => screen.getByRole('searchbox', { name: 'Search settings' });
const title = () => screen.getByRole('heading', { level: 1 });
const page = () => document.querySelector<HTMLElement>('.settings-content')!;
/** The rows on screen: a card the search empties is hidden. */
const rows = () => [...page().querySelectorAll('.set-label')].filter(l => !l.closest('[hidden]')).map(l => l.textContent);
async function open() {
  const env = await boot({ projects: TWO_PROJECTS });
  await env.user.keyboard('{Control>},{/Control}');
  await screen.findByRole('heading', { level: 1, name: 'General' });
  return env;
}

describe('the search in the page', () => {
  it('keeps the sections with a match, with their count, and in the page the rows that match, the match marked', async () => {
    const { user } = await open();
    await user.type(field(), 'windows');
    expect(listed().every(x => /\d$/.test(x ?? ''))).toBe(true);
    expect(listed().some(x => x!.startsWith('Notes'))).toBe(false);
    expect(rows()).toEqual(['Start with Windows']);
    expect(page().querySelector('.set-label mark')).toHaveTextContent('Windows');
    expect(screen.getByRole('switch', { name: 'Start with Windows' })).toBeInTheDocument();
    expect(screen.getByText('1 setting found for “windows”.')).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Sessions' })).toBeNull();
  });

  it('a card whose title matches shows all its rows', async () => {
    const { user } = await open();
    await user.type(field(), 'start-up');
    expect(within(screen.getByRole('region', { name: 'Start-up' })).getAllByText(/./, { selector: '.set-label' })).toHaveLength(3);
  });

  it('opens the first section with a match when the open one has none; clearing the field gives the previous one back', async () => {
    const { user } = await open();
    await user.type(field(), 'vocabulary-free zone');
    await user.clear(field());
    await user.type(field(), 'volume');
    expect(title()).toHaveTextContent('Sounds');
    expect(rows()).toEqual(['Volume']);
    await user.clear(field());
    expect(title()).toHaveTextContent('General');
    expect(listed()).toHaveLength(SECTIONS.length);
  });

  it('a section picked among the results keeps the search, and stays once the field is cleared', async () => {
    const { user } = await open();
    await user.type(field(), 'island');
    await user.click(nav().getByRole('button', { name: /^Keyboard shortcuts/ }));
    expect(title()).toHaveTextContent('Keyboard shortcuts');
    expect(field()).toHaveValue('island');
    await user.clear(field());
    expect(title()).toHaveTextContent('Keyboard shortcuts');
  });

  it('nothing found says so', async () => {
    const { user } = await open();
    await user.type(field(), 'zzz');
    expect(listed()).toEqual([]);
    expect(screen.getByText('No setting by that name.')).toBeVisible();
    expect(rows()).toEqual([]);
  });

  it('Escape in the field clears it and stays in Settings', async () => {
    const { user } = await open();
    await user.type(field(), 'volume');
    await user.keyboard('{Escape}');
    expect(field()).toHaveValue('');
    expect(title()).toHaveTextContent('General');
  });

  it('a link to a section clears the search, the section already open included', async () => {
    const { user } = await open();
    await user.type(field(), 'reopen');
    await user.click(nav().getByRole('button', { name: /^Keyboard shortcuts/ }));
    await user.click(screen.getByRole('button', { name: 'Edit the island’s shortcut' }));
    expect(title()).toHaveTextContent('Island');
    expect(field()).toHaveValue('');
    await user.type(field(), 'position');
    expect(rows()).toEqual(['Show the island', 'Screen', 'Island position', 'Island size']);
    await user.keyboard('{Control>},{/Control}');
    await waitFor(() => expect(field()).toHaveValue(''));
    expect(title()).toHaveTextContent('Island');
  });
});

describe('the index', () => {
  it('a section counted has something to show: every setting, searched by its name', async () => {
    await open();
    const names = new Set(Object.values(settingsIndex(en)).flatMap(all => all.map(e => e.label)));
    const empty: string[] = [];
    for (const name of names) {
      fireEvent.change(field(), { target: { value: name } });
      const shown = [...page().querySelectorAll('.set-row, .set-card')].some(x => !x.closest('[hidden]'));
      if (listed().length > 0 && !shown) empty.push(`${title().textContent}: ${name}`);
    }
    expect(empty).toEqual([]);
  }, 30_000);

  it('holds every setting each section shows', async () => {
    const { d, user } = await open();
    act(() => { d.push({ type: 'island', prefs: DEFAULT_ISLAND_PREFS }); });
    const index = settingsIndex(en);
    for (const id of SECTIONS) {
      await user.click(nav().getByRole('button', { name: new RegExp(`^${en.sections[id as SectionId]}`) }));
      expect(title()).toHaveTextContent(en.sections[id]);
      const known = index[id].map(e => e.label);
      for (const label of rows()) expect(known, `${id}: ${label}`).toContain(label);
      expect(index[id].length, id).toBeGreaterThan(0);
    }
  });
});
