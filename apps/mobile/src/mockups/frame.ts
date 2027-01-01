// Shows a mockup's page in the frame made for it (public/mockup-frame.html, docs/contracts/mobile-rework-contract.md §2).
import { MOCKUP_FRAME_PATH } from '@ledge/protocol/mockup-frame';

/** The frame says it is ready in a moment; past this it refused to draw (served without its sandbox) or could not load. */
export const FRAME_READY_MS = 10_000;

/**
 * Loads the frame in `iframe`, hands it `html`, and returns what stops it. No `sandbox` attribute on this outer iframe: a browser loads
 * a sandboxed one without the service worker, so the page would come from the relay each time and not from the accepted build. Its
 * sandbox comes with its headers, and the frame it makes inside carries the attribute.
 *
 * « ready » from that very window is all that is listened to, once: nothing the mockup says is ever content, an address or an action.
 */
export function showMockup(iframe: HTMLIFrameElement, html: string, on: { ready?(): void; failed(): void }): () => void {
  const stop = () => { clearTimeout(timer); window.removeEventListener('message', onMessage); };
  const timer = setTimeout(() => { stop(); on.failed(); }, FRAME_READY_MS);
  const onMessage = (e: MessageEvent) => {
    // An origin that is not opaque is a frame served without its sandbox.
    if (e.source === null || e.source !== iframe.contentWindow || e.origin !== 'null' || e.data !== 'ready') return;
    stop();
    // An opaque origin has no name to post to.
    iframe.contentWindow!.postMessage(html, '*');
    on.ready?.();
  };
  window.addEventListener('message', onMessage);
  iframe.src = MOCKUP_FRAME_PATH;
  return stop;
}
