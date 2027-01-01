/**
 * The page a mockup is shown in on the phone (docs/contracts/mobile-rework-contract.md §2). The relay serves it with these headers and the
 * app's service worker sets them again on the copy it keeps, so both read them here. No import: the pinned worker must stay small.
 */
export const MOCKUP_FRAME_PATH = '/mockup-frame.html';

/**
 * `sandbox allow-scripts`: an opaque origin, so no storage, no cookie and no access to the app. Inline code and `data:`/`blob:` only. No
 * `frame-src`, which falls back to `default-src 'none'`: the frame inside cannot be navigated anywhere, the relay included.
 */
export const MOCKUP_FRAME_CSP = [
  'sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline' data: blob:", "style-src 'unsafe-inline' data: blob:", 'img-src data: blob:',
  'font-src data: blob:', 'media-src data: blob:', "connect-src 'none'", "worker-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'"
].join('; ');

export const MOCKUP_FRAME_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': MOCKUP_FRAME_CSP,
  // No connection at all, the ones a content policy does not cover included. Chromium alone knows it today.
  'Connection-Allowlist': '()',
  'X-DNS-Prefetch-Control': 'off',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer'
};
