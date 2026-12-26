import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { agyAdapter } from '../src/adapters/agy.js';
import { dialogMismatch, hiddenCommandMatches, heldCommand, STALE } from '../src/adapters/types.js';

// Panes captured from Antigravity CLI 1.6.4 in tmux, the account and home folder replaced. Each one was a request Ledge
// did not show, or answered without having read it whole.
const fx = (n: string) => readFileSync(new URL(`./fixtures/panes/agy-164-${n}.txt`, import.meta.url), 'utf8');
const old = (n: string) => readFileSync(new URL(`./fixtures/panes/agy-${n}.txt`, import.meta.url), 'utf8');
const pane = (text: string, kind: 'permission' | 'diff' = 'permission') => ({ kind, text, source: 'pane' as const });
const PATH_COMMAND = 'PATH=/home/dev/.nvm/versions/node/v22.19.0/bin:/usr/local/bin:/usr/bin:/bin git status --short';
const TOOL = 'google-search-console/get_capabilities';

describe('agy 1.6.4: requests Ledge did not see', () => {
  it('an MCP tool: the tool it asks to call, without a note', () => {
    expect(agyAdapter.detectPrompt(fx('mcp'))).toEqual({ kind: 'permission', text: TOOL, noNote: true });
    expect(agyAdapter.atRest!(fx('mcp'))).toBe(false);
  });
  it('an MCP tool: refused with « No, deny tool call », always for this conversation only', () => {
    expect(agyAdapter.keysFor('accept', pane(TOOL), fx('mcp'))).toEqual([{ text: '1' }]);
    expect(agyAdapter.keysFor('deny', pane(TOOL), fx('mcp'))).toEqual([{ text: '4' }]);
    expect(agyAdapter.keysFor('always', pane(TOOL), fx('mcp'))).toEqual([{ text: '2' }]);
    expect(() => agyAdapter.keysFor('deny', pane(TOOL), fx('mcp'), 'no')).toThrow(/note/);
  });
  it('an MCP tool whose only lasting options write the settings, or only refusal is lasting: neither is picked', () => {
    const persists = fx('mcp').replace(/ in this conversation$/gm, ' (Persist to settings.json)');
    expect(() => agyAdapter.keysFor('always', pane(TOOL), persists)).toThrow(/always/);
    const lasting = fx('mcp').replace('No, deny tool call', "No, and always deny tool 'x' everywhere");
    expect(() => agyAdapter.keysFor('deny', pane(TOOL), lasting)).toThrow(/no refusal/);
  });
  it.each(['create-file', 'create-file-60col'])('a file to create (%s) is a diff: the file and its lines', n => {
    expect(agyAdapter.detectPrompt(fx(n))).toEqual({ kind: 'diff', text: 'Edit /tmp/demo/hello3.txt', body: '  1  +  hi' });
    expect(agyAdapter.keysFor('accept', pane('Edit /tmp/demo/hello3.txt', 'diff'), fx(n))).toEqual([{ text: '1' }]);
    expect(agyAdapter.keysFor('deny', pane('Edit /tmp/demo/hello3.txt', 'diff'), fx(n))).toEqual([{ text: '2' }]);
  });
  it.each(['   5  +', '1005  +'])('an empty added line at the top of a diff whose header is gone (« %s ») is not the header', line => {
    const headless = fx('create-file').replace('/tmp/demo/hello3.txt  +1', line);
    expect(agyAdapter.detectPrompt(headless)).toMatchObject({ text: 'Edit', truncated: true });
  });
  it.each([['command-path-wrapped-160col', PATH_COMMAND], ['command-path-180col', PATH_COMMAND], ['command-wrapped-60col', 'date +%Y']])('a long option that goes on at the left edge (%s)', (n, text) => {
    expect(agyAdapter.detectPrompt(fx(n))).toEqual({ kind: 'permission', text });
    expect(agyAdapter.keysFor('always', pane(text), fx(n))).toEqual([{ text: '2' }]);
    expect(agyAdapter.keysFor('deny', pane(text), fx(n))).toEqual([{ text: '4' }]);
  });
  it('a line at the left edge is an option\'s end only between the dialog\'s question and its hint', () => {
    // Without the question right above option 1, what precedes it cannot be told from a command.
    const between = fx('command-wrapped-60col').replace('Run this command?\n', 'Run this command?\nrm -rf /srv/data\n');
    expect(agyAdapter.detectPrompt(between)).toBeNull();
    // A wrapped option that reads as an option breaks the numbering.
    const fake = fx('command-wrapped-60col').replace("that start with 'date'", '  3. No, cancel');
    expect(agyAdapter.detectPrompt(fake)).toBeNull();
  });
  it('a subagent whose box names no tool call: a permission, never rest', () => {
    expect(agyAdapter.detectPrompt(fx('subagent'))).toEqual({ kind: 'permission', text: 'self: Command Runner: Bash(date +%Y)', noAlways: true, noNote: true });
    expect(agyAdapter.atRest!(fx('subagent'))).toBe(false);
    expect(agyAdapter.keysFor('accept', pane('self: Command Runner: Bash(date +%Y)'), fx('subagent'))).toEqual([{ keys: ['C-k'] }]);
  });
  it('a subagent\'s command of several lines shows all of them, in both drawings', () => {
    const now = fx('subagent').replace(' ┃ date +%Y', ' ┃ date +%Y\n ┃ rm -rf build');
    expect(agyAdapter.detectPrompt(now)?.text).toBe('self: Command Runner: Bash(date +%Y\nrm -rf build)');
    const before = old('subagent-approval').replace(' ┃ ● Bash(date +%m)', ' ┃ ● Bash(date +%m\n ┃ rm -rf build)');
    expect(agyAdapter.detectPrompt(before)?.text).toBe('research: Bash(date +%m\nrm -rf build)');
  });
  it('a subagent\'s box that cannot be read whole is flagged, or at least never rest', () => {
    expect(agyAdapter.detectPrompt(fx('subagent').replace(' ┃ date +%Y', ' ┃ date +%Y\n ┃ ⋯ (4 lines hidden)'))?.truncated).toBe(true);
    expect(agyAdapter.detectPrompt(fx('subagent').replace(' ┃ date +%Y', ' ┃ rm -rf build\n ┃ x needs approval for Bash\n ┃ date'))?.truncated).toBe(true);
    const unknown = fx('subagent').replace('needs approval for Bash', 'would like Bash');
    expect(agyAdapter.detectPrompt(unknown)).toBeNull();
    expect(agyAdapter.atRest!(unknown)).toBe(false);
  });
});

describe('agy 1.6.4: a command agy hides lines of', () => {
  const full = ['date +%Y', ...Array.from({ length: 29 }, (_, i) => `echo ligne ${i + 1}`)].join('\n');
  const shown = agyAdapter.detectPrompt(fx('command-hidden-lines'))!;
  it('is flagged as cut', () => {
    expect(shown).toEqual({ kind: 'permission', text: 'date +%Y\necho ligne 1\necho ligne 2\necho ligne 3\n⋯ (26 lines hidden)', truncated: true });
  });
  it('is the hook\'s command only when every visible line and the count of hidden ones agree', () => {
    expect(hiddenCommandMatches(shown.text, full)).toBe(true);
    expect(hiddenCommandMatches(shown.text, `${full}\nrm -rf ~`)).toBe(false);
    expect(hiddenCommandMatches(shown.text, full.replace('ligne 2', 'ligne two'))).toBe(false);
    expect(hiddenCommandMatches(`${shown.text}\nlast`, full)).toBe(false);
    expect(hiddenCommandMatches('date +%Y', 'date +%Y')).toBe(false); // nothing hidden: nothing to look up
  });
  it('is found among the calls held only when one command fits', () => {
    const other = full.replace('ligne 29', 'ligne vingt-neuf');
    expect(heldCommand(shown.text, [{ text: 'date', whole: true }, { text: full, whole: true }])).toBe(full);
    expect(heldCommand(shown.text, [{ text: full, whole: true }, { text: full, whole: true }])).toBe(full);
    expect(heldCommand(shown.text, [{ text: full, whole: true }, { text: other, whole: true }])).toBeUndefined();
    // One the hook cut could be the one on screen: its start fits.
    expect(heldCommand(shown.text, [{ text: full, whole: true }, { text: full.slice(0, 80), whole: false }])).toBeUndefined();
    expect(heldCommand(shown.text, [])).toBeUndefined();
  });
  it('the whole command answered is still the one on screen; another one is not', () => {
    expect(dialogMismatch(shown, pane(full))).toBeNull();
    expect(dialogMismatch(shown, pane(shown.text))).toBeNull();
    expect(dialogMismatch(shown, pane(`${full}\nls`))).toBe(STALE);
    expect(agyAdapter.promptGone!(fx('command-hidden-lines'), pane(full))).toBe(false);
    expect(agyAdapter.promptGone!(fx('command-hidden-lines'), pane('ls'))).toBe(true);
  });
});

describe('agy: no key for a choice that was not read', () => {
  const command = pane('date +%Y');
  it.each(['No, cancel', "Yes, and always allow for commands that start with 'date' (Persist to settings.json)"])('« accept » types nothing when option 1 is « %s »', first => {
    const swapped = old('permission-command').replace('1. Yes, run command', `1. ${first}`);
    expect(() => agyAdapter.keysFor('accept', command, swapped)).toThrow(/cannot be checked/);
  });
  it('types no number while a note field is open: it would go into the note', () => {
    for (const n of ['permission-note-field', 'permission-yes-note-field']) for (const d of ['accept', 'always', 'deny'] as const) {
      expect(() => agyAdapter.keysFor(d, command, old(n)), `${n} ${d}`).toThrow(/cannot be checked/);
    }
  });
  it('an option number is typed only into a question', () => {
    expect(() => agyAdapter.replyPlan('2', { kind: 'question', text: 'Which?', source: 'pane' }, fx('mcp'))).toThrow(/cannot be checked/);
  });
  it('text goes only to the input box: shown at rest, at work and under a subagent\'s box, not under a dialog', () => {
    for (const p of [old('rest-ask'), old('rest-auto'), old('rest-draft'), old('working'), fx('subagent')]) expect(agyAdapter.inputShown!(p)).toBe(true);
    for (const p of [fx('mcp'), fx('mcp').replace(/^MCP$/m, 'Something new'), fx('create-file'), old('question'), old('trust')]) expect(agyAdapter.inputShown!(p)).toBe(false);
  });
});

describe('agy: the trace of a window Ledge does not read', () => {
  const unknown = fx('mcp').replace(/^MCP$/m, 'Plan approval');
  it('names its title and last lines, never its body', () => {
    expect(agyAdapter.unreadWindow!(unknown)).toBe('title "Plan approval", last line "↑/↓ Navigate · tab Amend | esc to cancel"');
  });
  it('copies neither a title nor a last line that could be content', () => {
    const odd = unknown.replace(/^Plan approval$/m, 'curl -H token=abc').replace(/^esc to cancel.*$/m, 'esc to leave dev@example.com');
    expect(agyAdapter.unreadWindow!(odd)).toBe('title unknown, last line "↑/↓ Navigate · tab Amend | esc to leave […]"');
    const body = unknown.replace(/^esc to cancel.*$/m, 'export TOKEN=abc');
    expect(agyAdapter.unreadWindow!(body)).toBe('title "Plan approval", last line not copied');
  });
  it('says nothing of a request it reads, of rest, of work, or of a pane that shows no window', () => {
    for (const p of [fx('mcp'), fx('create-file'), fx('command-hidden-lines'), fx('subagent'), old('rest-ask'), old('rest-banner'), old('working'), old('trust'), '', 'dev@host:~$ ']) expect(agyAdapter.unreadWindow!(p)).toBeNull();
  });
  it('a subagent\'s box it cannot read counts as one', () => {
    expect(agyAdapter.unreadWindow!(fx('subagent').replace('needs approval for Bash', 'would like Bash'))).toBe('title "subagent", last line not copied');
  });
});
