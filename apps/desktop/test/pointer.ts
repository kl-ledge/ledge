/** jsdom has no PointerEvent: a MouseEvent that carries the pointer's id and type stands in, so that a press keeps its coordinates. Each window has its own. */
export function givePointer(view: Window & typeof globalThis): void {
  if (typeof view.PointerEvent !== 'undefined') return;
  view.PointerEvent = class extends view.MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  } as unknown as typeof PointerEvent;
}
// Imported for its effect.
givePointer(window);
