/** The window the user last pressed a key or a button in: what they ask from a window is answered in that window. */

let from: Document = document;

/** What each open detached window releases when it goes. */
const open = new Map<Window, Set<() => void>>();

/** `then` comes once, when `view` goes: on its own `pagehide`, or when whoever notices it first says so, a webview destroyed at once telling nothing. */
export function whenGone(view: Window, then: () => void): void {
  let held = open.get(view);
  if (!held) {
    open.set(view, held = new Set());
    view.addEventListener('pagehide', () => windowGone(view));
  }
  held.add(then);
}

/** `view` is closed, or about to be. */
export function windowGone(view: Window): void {
  const held = open.get(view);
  open.delete(view);
  held?.forEach(then => then());
}

const releaseClosed = (): void => { for (const view of [...open.keys()]) if (view.closed) windowGone(view); };

/** Also when a key opens a menu, or a press is only heard as a click. */
const PRESSES = ['pointerdown', 'keydown', 'click', 'contextmenu'] as const;

/** Every window of the app is watched for as long as it is open. */
export function watchPresses(view: Window): void {
  const page = view.document;
  for (const press of PRESSES) view.addEventListener(press, () => { from = page; releaseClosed(); }, true);
  if (page !== document) whenGone(view, () => { if (from === page) from = document; });
}
watchPresses(window);
// The main window takes the keyboard back when a detached one is destroyed.
window.addEventListener('focus', releaseClosed);

/** Every open window's page, the main one first: a view drawn in a detached window is looked for there too. */
export const openPages = (): Document[] => { releaseClosed(); return [document, ...[...open.keys()].map(view => view.document)]; };

/** The page to answer in. */
export const askedFrom = (): Document => { releaseClosed(); return from; };
