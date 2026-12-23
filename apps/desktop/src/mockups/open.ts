import type { Mockup } from '@ledge/protocol';
import { activate, close, find, keyOf, open } from '../workspace/model';
import type { Tab } from '../workspace/model';
import type { WorkspaceStore } from '../workspace/store';
import { mockupRef, parseMockupRef, type MockupOrigin } from './model';

/** The lists the preview tabs were opened with, by origin, until the tab reads its own: the page shows at once, ‹ › included. */
const lists = new Map<string, readonly Mockup[]>();
const originKey = (o: MockupOrigin): string => (o.kind === 'session' ? `s\u0000${o.id}` : `c\u0000${o.machine}\u0000${o.card}`);

export function knownList(origin: MockupOrigin): readonly Mockup[] | undefined { return lists.get(originKey(origin)); }
export function keepList(origin: MockupOrigin, list: readonly Mockup[]): void { lists.set(originKey(origin), list); }

export const mockupTab = (origin: MockupOrigin, path: string): Tab => ({ kind: 'mockup', ref: mockupRef(origin, path) });

/** Opens `mockup`'s preview (card 4, A): one tab per origin, beside the one clicked from. The origin's preview already open moves to
 *  this mockup and comes forward; else a tab opens in the group to the right (a new one when there is none). */
export function openMockup(store: WorkspaceStore, origin: MockupOrigin, mockup: Mockup, list: readonly Mockup[]): void {
  keepList(origin, list);
  const want = mockupTab(origin, mockup.path);
  const mine = (t: Tab) => t.kind === 'mockup' && originKey(parseMockupRef(t.ref)?.origin ?? { kind: 'session', id: '' }) === originKey(origin);
  const open1 = store.get().groups.flatMap(g => g.tabs).find(mine);
  if (open1 && keyOf(open1) !== keyOf(want)) moveMockup(store, open1, origin, mockup);
  store.update(w => {
    const hit = find(w, keyOf(want));
    return hit ? { ...activate(w, hit.group.id, hit.index), focus: hit.group.id } : open(w, want, 'right');
  });
}

/** ‹ ›: the preview tab moves to another mockup of its list, in place (its key changes, the tab stays where it is). A tab already
 *  open on that mockup elsewhere closes first: a key is open once. */
export function moveMockup(store: WorkspaceStore, from: Tab, origin: MockupOrigin, to: Mockup): void {
  const want = mockupTab(origin, to.path);
  if (keyOf(want) === keyOf(from)) return;
  store.update(w => {
    const out = find(w, keyOf(want)) ? close(w, keyOf(want)) : w;
    const hit = find(out, keyOf(from));
    if (!hit) return out;
    const g = hit.group;
    const tabs = g.tabs.map((t, i) => (i === hit.index ? want : t));
    const moved = { ...g, tabs, active: hit.index, ...(g.preview === keyOf(from) ? { preview: keyOf(want) } : {}) };
    return { ...out, groups: out.groups.map(x => (x.id === g.id ? moved : x)) };
  });
}
