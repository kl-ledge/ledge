import type { Messages } from '../i18n/lang';
import type { SectionId } from '../nav/state';
import { SECTIONS } from '../nav/state';
import { AGENT_NAMES } from '../native/agents';

/* « Chercher un réglage » (docs/mockups/roles/refonte.html, tab 1): what the nav searches while only one section is on screen. */

/** A text as the search compares it: no accent, no capital, straight apostrophes. */
export const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase();

/** Where the query stands in a text, as [start, end) of the text as written; null when it is not there or nothing is asked. */
export function foundIn(query: string, text: string): [number, number] | null {
  const q = plain(query.trim());
  if (!q) return null;
  let folded = '';
  // For each folded character, the written one it comes from: folding may drop some or make more of them.
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) for (const c of plain(text[i]!)) { folded += c; from.push(i); }
  const at = folded.indexOf(q);
  if (at < 0) return null;
  const next = at + q.length;
  return [from[at]!, next < from.length ? from[next]! : text.length];
}

export const matches = (query: string, label: string, hint?: string): boolean => {
  const q = plain(query.trim());
  return plain(label).includes(q) || (hint !== undefined && plain(hint).includes(q));
};

/** A setting as the search knows it: its label, the words beside it (its hint, its choices), and its card's title. */
export interface Indexed { label: string; hint?: string; card?: string; /** Its card is shown whole once found: it has no row to choose from. */ whole?: true }

export type SettingsIndex = Record<SectionId, readonly Indexed[]>;

/** Every setting by section, in the language shown. A card with no row of its own stands by its title. A new row is added here:
 *  test/settings-search.test.tsx fails otherwise. */
export function settingsIndex(t: Messages): SettingsIndex {
  const s = t.settings;
  const words = (...w: readonly string[]) => w.join(' · ');
  const card = (title: string | undefined, rows: readonly Indexed[]): Indexed[] => rows.map(r => (title === undefined ? r : { ...r, card: title }));
  const alone = (title: string, hint?: string): Indexed => ({ label: title, hint, card: title, whole: true });
  const g = s.general, u = s.updates, a = s.appearance, w = s.workspace, i = s.island, n = s.notifications, o = s.sounds, d = s.dictation, m = s.mobile, k = s.shortcuts;
  const rig = t.ide.openrigPage;
  const updates = card(u.title, [{ label: u.version(null) }, { label: u.auto, hint: u.autoHint }, { label: u.never, hint: words(u.check, u.source) }]);
  const keys = (rows: readonly (readonly [string, string])[]): Indexed[] => rows.map(([key, label]) => ({ label, hint: key }));
  return {
    general: [
      ...card(t.native.agents.title, [{ label: AGENT_NAMES.claude }, { label: AGENT_NAMES.codex }]),
      ...card(g.blocks.start, [{ label: g.lang, hint: words(g.langHint, g.langs.fr, g.langs.en) }, { label: g.autostart, hint: g.autostartHint }, { label: t.ide.resumeSetting, hint: t.ide.resumeHint }]),
      ...card(g.blocks.sessions, [{ label: g.tool, hint: g.toolHint }, { label: g.view, hint: g.viewHint }, { label: g.past, hint: g.pastHint }]),
      ...card(g.blocks.limits, [{ label: g.context, hint: g.contextHint }, { label: g.usageAlert, hint: g.usageAlertHint }, { label: g.accounts, hint: g.accountsHint }]),
      ...updates
    ],
    appearance: [
      ...card(a.profile, [{ label: a.avatar, hint: a.avatarHint }]),
      ...card(a.blocks.colors, [{ label: a.theme, hint: words(a.themeHint, a.themes.light[0], a.themes.dark[0]) }, { label: a.pack, hint: a.packHint }, { label: a.accent, hint: a.accentHint }]),
      ...card(a.blocks.reading, [{ label: a.scale, hint: a.scaleHint }, { label: a.reduced, hint: a.reducedHint }])
    ],
    workspace: [
      ...card(w.opening, [{ label: w.openSession, hint: words(w.active, w.right) }, { label: w.boot, hint: words(w.bootLast, w.bootFixed, w.bootAtelier) }, { label: w.dispositions }, { label: w.openIn }]),
      ...card(w.bars, [{ label: w.usage }, { label: w.alertBefore, hint: w.alertAfter }, { label: w.tabColour, hint: w.tabColourHint }]),
      ...card(w.terminals, [{ label: w.webglBefore, hint: w.webglAfter }, { label: w.wheel, hint: w.wheelHint }])
    ],
    island: [
      ...card(i.place, [{ label: i.show, hint: i.showHint }, { label: i.screen, hint: i.screenHint(null) }, { label: i.position, hint: i.positionHint }, { label: i.islandScale, hint: i.islandScaleHint }]),
      ...card(i.does, [{ label: i.quick, hint: i.quickHint }, { label: i.finished, hint: i.finishedHint }, { label: i.shortcut, hint: i.shortcutHint }])
    ],
    notifications: [{ label: n.dnd, hint: n.dndHint }, { label: n.finished, hint: words(n.finishedHint, ...Object.values(n.modes)) }],
    sounds: [
      { label: o.enabled, hint: o.enabledHint }, { label: o.volume, hint: o.volumeHint },
      ...card(o.when, [...Object.values(o.categories).map(label => ({ label })), { label: o.behind, hint: o.behindHint }])
    ],
    projects: [alone(s.projects.suggest.title, s.projects.suggest.hint), alone(s.projects.title, s.projects.note), alone(s.projects.rules, s.projects.rulesNote)],
    // Each role is added by the page, which asks this machine for them (roles/model.ts, roleEntries).
    roles: [alone(s.roles.everywhere, s.hints.roles)],
    notes: [{ label: '~/.ledge/context', hint: s.notes.intro, card: s.notes.title, whole: true }],
    openrig: [
      { label: rig.onStart, hint: words(rig.relaunch, rig.noKernel) }, { label: rig.perm, hint: rig.permHint }, { label: rig.beforeStop, hint: words(rig.snapshot, rig.askBusy) },
      { label: rig.infra.updates.setting.row, hint: rig.infra.updates.setting.notify }, { label: rig.repoSpecs, hint: rig.repoSearch.join('') },
      ...card(rig.person.title, [{ label: rig.person.who }, { label: rig.person.delivery, hint: rig.person.hint }])
    ],
    machines: [
      ...card(s.machines.self.title, [{ label: s.machines.self.field, hint: s.machines.self.hint }]),
      alone(s.machines.title, words(s.machines.noteLead + s.machines.noteShared + s.machines.noteRest, s.machines.add))
    ],
    mobile: [
      ...card(m.connection, [{ label: m.access, hint: m.accessHint }, { label: m.terminalInput, hint: m.terminalInputHint }, { label: m.relay, hint: m.relayHint }, { label: m.account, hint: m.accountHint }, { label: m.status }]),
      alone(m.devices, m.devicesHint)
    ],
    dictation: [
      { label: d.enabled, hint: d.offHint }, { label: d.model, hint: words(d.models.turbo, d.models.small) }, { label: d.accel, hint: d.accelHint }, alone(d.before, d.beforeNote),
      ...card(d.usage, [
        { label: d.hold, hint: d.holdHint }, { label: d.click }, { label: d.lang, hint: d.langHint }, { label: d.mic }, { label: d.send, hint: d.sendHint }, { label: d.vocabulary, hint: d.vocabularyHint }
      ])
    ],
    shortcuts: [
      ...card(k.global, [{ label: k.globalRows.island }, { label: k.globalRows.newSession }, { label: k.globalRows.theme }]),
      ...card(k.island, [{ label: k.islandRows.yn }, { label: k.islandRows.digits }, { label: k.islandRows.open }, { label: k.islandRows.dnd, hint: k.islandRows.dndHint }, { label: k.islandRows.esc }]),
      ...card(k.title, keys(t.shortcuts.rows)),
      ...card(t.shortcuts.ide.title, keys(t.shortcuts.ide.rows))
    ],
    about: [alone(s.about.versions, words(s.about.app, s.about.latest)), ...updates]
  };
}

export const hits = (query: string, e: Indexed): boolean => matches(query, e.label, e.hint) || (e.card !== undefined && matches(query, e.card));

/** What this machine or this moment does not offer, by section: the labels of rows the page would not draw. */
export type Absent = Partial<Record<SectionId, readonly string[] | 'all'>>;

/** How many settings of each section the query finds. */
export function countsOf(query: string, index: SettingsIndex, absent: Absent): Record<SectionId, number> {
  return Object.fromEntries(SECTIONS.map(id => {
    const gone = absent[id];
    return [id, gone === 'all' ? 0 : index[id].filter(e => !gone?.includes(e.label) && hits(query, e)).length];
  })) as Record<SectionId, number>;
}
