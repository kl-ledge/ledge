/** The window the user last pressed a key or a button in: what they ask from a window is answered in that window. */

let from: Document = document;

/** Also when a key opens a menu, or a press is only heard as a click. */
const PRESSES = ['pointerdown', 'keydown', 'click', 'contextmenu'] as const;

/** Every window of the app is watched for as long as it is open. */
export function watchPresses(view: Window): void {
  const page = view.document;
  for (const press of PRESSES) view.addEventListener(press, () => { from = page; }, true);
  view.addEventListener('pagehide', () => { if (from === page) from = document; });
}
watchPresses(window);

/** The page to answer in. */
export const askedFrom = (): Document => from;
