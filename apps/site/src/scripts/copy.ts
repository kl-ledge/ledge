/** How long the button says the command was copied. */
const COPIED_MS = 2_000;

// Puts a copy button on every command of the setup page. Without this script there is no button, and the command is
// selected by hand. A browser that refuses the clipboard gets the command selected, ready for Ctrl+C.
export function initCopy(): void {
  const labels = document.querySelector<HTMLElement>('[data-copy-label]')?.dataset;
  if (!labels) return;
  for (const block of document.querySelectorAll<HTMLElement>('[data-command]')) {
    const command = block.querySelector('code');
    const bar = block.querySelector('[data-command-bar]');
    if (!command || !bar) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cb__copy';
    button.setAttribute('aria-live', 'polite');
    button.textContent = labels.copyLabel ?? '';
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(command.textContent ?? '');
        button.textContent = labels.copiedLabel ?? '';
        window.setTimeout(() => { button.textContent = labels.copyLabel ?? ''; }, COPIED_MS);
      } catch {
        window.getSelection()?.selectAllChildren(command);
      }
    });
    bar.append(button);
  }
}
