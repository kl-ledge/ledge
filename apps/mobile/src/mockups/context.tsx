import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { PhoneMockup, PhoneMockupsOf, PhoneSession } from '@ledge/protocol';
import type { PhoneLink } from '../link/link';
import { createMockupDesk, hasThumb, mockupsKey, otherPc, type MockupDesk, type MockupListing } from '../state/mockups';
import type { MissionsStore } from '../state/missions';
import type { MobileStore } from '../state/store';
import { createLayers, type Layers } from './layers';

export interface MockupsValue { desk: MockupDesk; layers: Layers; store: MobileStore }
const Context = createContext<MockupsValue | null>(null);
export const useMockups = (): MockupsValue | null => useContext(Context);
/** Where a question shown alone finds the mission it belongs to. */
const Missions = createContext<MissionsStore | null>(null);
export const useMissionsStore = (): MissionsStore | null => useContext(Missions);

/** The mockups' desk and what covers the app: they live with the link, and end with it. Without it, no screen offers a mockup. */
export function MockupsProvider({ link, store, missions = null, children }: { link: PhoneLink; store: MobileStore; missions?: MissionsStore | null; children: ReactNode }) {
  const [value, setValue] = useState<MockupsValue | null>(null);
  useEffect(() => {
    const v = { desk: createMockupDesk(link), layers: createLayers(), store };
    setValue(v);
    // Another PC may be next: nothing of this one stays over its screens.
    const off = link.subscribe(() => { if (otherPc(link.state())) v.layers.leave(); });
    return () => { off(); v.desk.close(); v.layers.stop(); setValue(null); };
  }, [link, store]);
  return <Context.Provider value={value}><Missions.Provider value={missions}>{children}</Missions.Provider></Context.Provider>;
}

const none = () => () => undefined;
/** A list older than this is asked again by a screen that opens: a mockup may have been made meanwhile. */
export const LIST_FRESH_MS = 5000;

/**
 * The mockups of a session or a mission, asked for when something on screen starts to show them, and again each time `beat` changes. Undefined when this PC has none to offer (an older one, or an agent not chosen yet).
 */
export function useListing(of: PhoneMockupsOf | null, beat?: unknown): MockupListing | undefined {
  const m = useMockups();
  const on = useOn();
  const id = of && m && on.offers ? mockupsKey(of) : null;
  const ref = useRef(of);
  ref.current = of;
  const first = useRef({ id, beat });
  useEffect(() => {
    if (!id || !on.fresh || !m) return;
    const again = first.current.id === id && first.current.beat !== beat;
    first.current = { id, beat };
    void m.desk.load(ref.current!, { again, older: LIST_FRESH_MS });
  }, [m, id, on.fresh, beat]);
  return useSyncExternalStore(m?.desk.subscribe ?? none, () => (id && ref.current ? m?.desk.listing(ref.current) : undefined));
}

const nowhere = { fresh: false, offers: false };
/** Whether the link is up, and whether this PC answers about mockups: an older one is never asked, so nothing waits for it. */
function useOn(): { fresh: boolean; offers: boolean } {
  const m = useMockups();
  const sub = m?.store.subscribe ?? none;
  const fresh = useSyncExternalStore(sub, () => m?.store.getState().fresh ?? false);
  const offers = useSyncExternalStore(sub, () => !!m?.store.getState().daemon?.mockups);
  return m ? { fresh, offers } : nowhere;
}

/** What an agent wrote itself, listed again when it ends a turn or stops to ask: a mockup it just wrote shows then. */
export function useSessionMockups(session: PhoneSession | undefined): PhoneMockup[] {
  const l = useListing(session ? { session: session.id } : null, session?.state === 'working');
  return l?.items.filter(i => i.source === 'session') ?? [];
}

/** The thumb of a mockup, asked for once it is near the screen. */
export function useThumb(item: PhoneMockup): { ref: (el: Element | null) => void; url: string | undefined } {
  const m = useMockups();
  const [el, setEl] = useState<Element | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!el) return;
    if (typeof IntersectionObserver !== 'function') { setNear(true); return; }
    const o = new IntersectionObserver(es => setNear(es.at(-1)!.isIntersecting), { rootMargin: '200px' });
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  const wanted = near && hasThumb(item);
  const now = useRef(item);
  now.current = item;
  useEffect(() => (wanted ? m?.desk.want(now.current) : undefined), [m, wanted, item.key]);
  const url = useSyncExternalStore(m?.desk.subscribe ?? none, () => m?.desk.thumb(item));
  // A new connection renames every mockup: its picture stays until the new one is here.
  const last = useRef(url);
  if (url) last.current = url;
  return { ref: useCallback(setEl, []), url: url ?? last.current };
}
