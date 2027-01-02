// What a session puts to the user is answered in its chat (docs/mockups/requests-in-chat).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { fakeSession } from '@ledge/fleet/test/mockDaemon';
import type { ClientMessage, Session, Task, ThreadItem } from '@ledge/protocol';
import { setCodecForTests } from '@ledge/ui/images';
import { boot, closeDaemons, PROJECTS } from './helpers';
import { resetRequestsForTests } from '../src/session/useRequests';
import { resetDictationPrefsForTests, setDictationPrefs } from '../src/voice/prefs';
import { resetVoiceStoreForTests } from '../src/voice/store';
import { askersOf, asksUser, taskPlace } from '../src/tasks/requests';

/** The island asking Desktop to open something. */
const island = vi.hoisted(() => ({ open: null as ((raw: string) => void) | null }));
/** The shell's dictation: what it is asked, and its events, which the test emits. */
const voice = vi.hoisted(() => ({ on: new Map<string, Set<(p: unknown) => void>>(), stop: vi.fn(), cancel: vi.fn(), session: 0 }));
vi.mock('../src/tauri/bridge', async orig => ({
  ...(await orig<typeof import('../src/tauri/bridge')>()),
  voiceStatus: async () => ({ available: true, models: { turbo: true, small: false }, loaded: 'turbo', accel: 'gpu', accelReason: null, download: null }),
  voiceStart: async () => ++voice.session, voiceStop: voice.stop, voiceCancel: voice.cancel,
  onVoice: (event: string, fn: (p: unknown) => void) => { const all = voice.on.get(event) ?? new Set(); voice.on.set(event, all.add(fn)); return () => { all.delete(fn); }; },
  onOpenTarget: (fn: (raw: string) => void) => { island.open = fn; return () => { island.open = null; }; }
}));

const at = (s: number) => new Date(Date.UTC(2026, 10, 4, 10, 0, s)).toISOString();
const QUESTION = 'The suite fails one time in ten. Options: 1) run it again; 2) fix the test first. My recommendation: 2. It would come back.';
const ask = (extra: Partial<Task> = {}): Task => ({ id: 't00000a', title: 'Fix the flaky test?', text: QUESTION, giver: 'otto', giverName: 'Otto', owner: 'ledge', ownerName: 'Ledge', state: 'open', at: at(10), updatedAt: at(10), log: [], ...extra });
const free = (extra: Partial<Task> = {}) => ask({ id: 't00000b', title: 'Which folder?', text: 'I do not know where the photos go.', at: at(20), ...extra });
const note = (extra: Partial<Task> = {}) => ask({ id: 't00000c', title: 'Nova note', text: undefined, at: at(30), brain: { kind: 'add', note: 'machines', fact: 'The Pi has 906 MB', source: 'free -h' }, ...extra } as Partial<Task>);
const report = (extra: Partial<Task> = {}) => ask({ id: 't00000d', title: 'x', text: undefined, at: at(40), report: { kind: 'bug', title: 'The list jumps', detail: 'It scrolls back to the top.' }, ...extra } as Partial<Task>);
const THREAD: ThreadItem[] = [
  { kind: 'prompt', id: 'p1', at: at(0), turn: 1, text: 'Run the suite' },
  { kind: 'reply', id: 'r1', at: at(5), turn: 1, text: 'I need your word.' }
];
const otto = (extra: Partial<Session> = {}) => fakeSession('otto', { name: 'Otto', cwd: '/w/ledge', state: 'idle', ...extra });
const nova = (extra: Partial<Session> = {}) => fakeSession('nova', { name: 'Nova', cwd: '/w/ledge', state: 'idle', ...extra });

type Env = Awaited<ReturnType<typeof boot>>;
const row = (name: RegExp) => screen.getAllByRole('button', { name }).find(b => b.closest('.st-row'))!;
async function openOtto(tasks: Task[], session: Partial<Session> = {}): Promise<Env> {
  const env = await boot({ machines: [{ id: 'local', label: 'Local' }], projects: PROJECTS, sessions: [otto(session), nova()] });
  env.d.thread('otto', THREAD);
  for (const task of tasks) env.d.push({ type: 'task.updated', task });
  await env.user.click(row(/^Otto/));
  await screen.findByText('I need your word.');
  return env;
}
/** What the daemon does with an answer: refuses it, or closes the task, tells so, and answers. */
function answers(d: Env['d'], outcome: { reason?: string; silent?: true } = {}) {
  d.onMessage(m => {
    if (m.type !== 'action.run' || outcome.silent) return;
    if (!outcome.reason) d.push({ type: 'task.updated', task: ask({ id: String(m.args.task), state: 'done', result: String(m.args.answer), updatedAt: at(50) }) });
    d.push({ type: 'action.result', rid: m.rid, action: m.action, ...(outcome.reason ? { reason: outcome.reason, code: 'closed' } : {}) } as never);
  });
}
const sent = (d: Env['d']) => d.received.filter((m): m is Extract<ClientMessage, { type: 'action.run' }> => m.type === 'action.run');
const replies = (d: Env['d']) => d.received.filter(m => m.type === 'session.reply');
const card = (name: RegExp) => screen.findByRole('region', { name });
const field = (name: string | RegExp = 'Your answer to Otto') => screen.getByRole('textbox', { name });
const composer = () => document.querySelector<HTMLTextAreaElement>('.session-reply form textarea')!;

beforeEach(() => { localStorage.clear(); resetRequestsForTests(); });
afterEach(async () => { cleanup(); await closeDaemons(); });

describe('a question with options', () => {
  it('shows who asks, its text and its choices; one choice is sent, and the thread says it', async () => {
    const { d, user } = await openOtto([ask()]);
    answers(d);
    const box = within(await card(/^Otto asks you a question$/));
    expect(box.getByRole('heading', { name: 'Fix the flaky test?' })).toBeVisible();
    expect(box.getByText('The suite fails one time in ten.')).toBeVisible();
    expect(box.getByText('It would come back.')).toBeVisible();
    const choices = within(box.getByRole('radiogroup', { name: 'Choices offered' })).getAllByRole('radio');
    expect(choices).toHaveLength(2);
    expect(choices[1]!.closest('label')).toHaveTextContent('Fix the test first' + 'recommended');
    expect(choices[0]!.closest('label')).not.toHaveTextContent('recommended');
    expect(box.getByRole('button', { name: 'Send this choice' })).toBeDisabled();
    await user.click(choices[0]!);
    await user.click(box.getByRole('button', { name: 'Send this choice' }));
    await waitFor(() => expect(sent(d)).toEqual([{ type: 'action.run', rid: expect.any(String), action: 'task.answer', args: { task: 't00000a', answer: 'run it again' }, confirmed: true }]));
    await waitFor(() => expect(screen.queryByRole('region', { name: /asks you/ })).toBeNull());
    const done = document.querySelector<HTMLElement>('.cw .cc-card')!;
    expect(done).toHaveTextContent(/You answered/);
    expect(done).toHaveTextContent(/run it again/i);
    // After what the agent had said when it asked.
    expect(screen.getByText('I need your word.').compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The keyboard goes on in the message field, which is the ordinary one again.
    expect(composer()).toHaveFocus();
    expect(composer()).toHaveAccessibleName('Reply to the agent');
  });

  it('the keyboard alone answers: Tab to the choices, an arrow, Enter', async () => {
    const { d, user } = await openOtto([ask()]);
    answers(d);
    const radios = within(await card(/asks you a question/)).getAllByRole('radio');
    act(() => radios[0]!.focus());
    await user.keyboard(' ');
    await user.keyboard('{ArrowDown}');
    expect(radios[1]).toBeChecked();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(sent(d)[0]?.args.answer).toBe('fix the test first'));
  });

  it('writing undoes the choice; going back to the field after a choice gives the text back', async () => {
    const { d, user } = await openOtto([ask()]);
    answers(d);
    const [first] = within(await card(/asks you a question/)).getAllByRole('radio');
    await user.type(field(), 'Neither');
    await user.click(first!);
    expect(field()).toHaveValue('');
    expect(first).toBeChecked();
    await user.click(field());
    expect(field()).toHaveValue('Neither');
    expect(first).not.toBeChecked();
    await user.keyboard(', wait{Enter}');
    await waitFor(() => expect(sent(d)[0]?.args).toEqual({ task: 't00000a', answer: 'Neither, wait' }));
    await waitFor(() => expect(composer()).toHaveValue(''));
    expect(replies(d)).toEqual([]);
  });
});

describe('a question without options', () => {
  it('the message field answers it, as it is: a slash and a « ! » are words, not commands', async () => {
    const { d, user } = await openOtto([free()]);
    answers(d);
    const box = within(await card(/^Otto asks you for something$/));
    expect(box.queryByRole('radiogroup')).toBeNull();
    expect(box.getByText('I do not know where the photos go.')).toBeVisible();
    expect(field()).toHaveAttribute('placeholder', 'Write your answer to Otto…');
    expect(screen.getByRole('button', { name: 'Answer' })).toBeDisabled();
    fireEvent.change(field(), { target: { value: '/photos, not !tmp' } });
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Answer' }));
    await waitFor(() => expect(sent(d)[0]?.args).toEqual({ task: 't00000b', answer: '/photos, not !tmp' }));
    expect(replies(d)).toEqual([]);
  });

  it('a refusal and a silent daemon are said in the card, the text stays', async () => {
    const { d, user } = await openOtto([free()]);
    answers(d, { reason: 'the disk is full' });
    await user.type(field(), 'Photos{Enter}');
    expect(await within(await card(/asks you for/)).findByRole('alert')).toHaveTextContent('Answer refused: the disk is full');
    expect(field()).toHaveValue('Photos');
  });

  it('handled elsewhere while it was being answered: said, and the text stays in the field', async () => {
    const { d, user } = await openOtto([free()]);
    await user.type(field(), 'Photos');
    d.push({ type: 'task.updated', task: free({ state: 'done', result: 'Downloads', updatedAt: at(50) }) });
    const gone = within(await card(/^Already handled elsewhere$/));
    expect(gone.getByText(/What you wrote is still in the field/)).toBeVisible();
    expect(composer()).toHaveValue('Photos');
    await user.click(gone.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: /Already handled/ })).toBeNull();
    expect(composer()).toHaveValue('Photos');
    expect(sent(d)).toEqual([]);
  });

  it('someone faster: the daemon closes it with their answer, ours comes back', async () => {
    const { d, user } = await openOtto([free()]);
    d.onMessage(m => {
      if (m.type !== 'action.run') return;
      d.push({ type: 'task.updated', task: free({ state: 'done', result: 'Downloads', updatedAt: at(50) }) });
      d.push({ type: 'action.result', rid: m.rid, action: m.action, reason: 'task t00000b is closed', code: 'closed' } as never);
    });
    await user.type(field(), 'Photos{Enter}');
    await card(/^Already handled elsewhere$/);
    expect(composer()).toHaveValue('Photos');
  });
});

describe('« Later » and several requests', () => {
  it('folds to a line; the field then sends an ordinary message; « Answer » unfolds it', async () => {
    const { d, user } = await openOtto([free()]);
    await user.click(within(await card(/asks you for/)).getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('region', { name: /asks you for/ })).toBeNull();
    const line = screen.getByRole('button', { name: 'Which folder? Answer' });
    expect(line).toHaveFocus();
    await user.type(composer(), 'Carry on{Enter}');
    await waitFor(() => expect(d.received.some(m => 'text' in m && m.text === 'Carry on')).toBe(true));
    expect(sent(d)).toEqual([]);
    await user.click(line);
    expect(await card(/asks you for/)).toBeVisible();
  });

  it('the oldest first, « 1 of 2 »; once put away, the next one shows', async () => {
    const { user } = await openOtto([free(), ask()]);
    const first = within(await card(/asks you a question/));
    expect(first.getByText('1 of 2')).toBeVisible();
    expect(screen.queryByRole('region', { name: /asks you for/ })).toBeNull();
    await user.click(first.getByRole('button', { name: 'Later' }));
    expect(within(await card(/asks you for/)).getByText('2 of 2')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Fix the flaky test? Answer' })).toBeVisible();
  });

  it('a question that comes while a message is being written arrives folded: Enter sends the message, not an answer', async () => {
    const { d, user } = await openOtto([]);
    await user.type(composer(), 'Carry on');
    d.push({ type: 'task.updated', task: free() });
    expect(await screen.findByRole('button', { name: 'Which folder? Answer' })).toBeVisible();
    await user.type(composer(), '{Enter}');
    await waitFor(() => expect(d.received.some(m => 'text' in m && m.text === 'Carry on')).toBe(true));
    expect(sent(d)).toEqual([]);
  });

  it('the same with an image alone in the field: it goes with a message, never with an answer', async () => {
    setCodecForTests({ async decode() { return { width: 8, height: 6, async draw() { return { async encode(mime: 'image/webp' | 'image/jpeg') { return new Blob([new Uint8Array(10)], { type: mime }); } }; } }; } });
    try {
      const { d } = await openOtto([]);
      fireEvent.paste(composer(), { clipboardData: { files: [new File([new Uint8Array(8)], 'shot.png', { type: 'image/png' })], items: [], types: ['Files'], getData: () => '' } });
      await waitFor(() => expect(document.querySelector('[data-chip]')).not.toBeNull());
      d.push({ type: 'task.updated', task: free() });
      expect(await screen.findByRole('button', { name: 'Which folder? Answer' })).toBeVisible();
      expect(composer()).toHaveAccessibleName('Reply to the agent');
      expect(document.querySelector('[data-chip]')).not.toBeNull();
    } finally { setCodecForTests(null); }
  });
});

describe('a note and a report', () => {
  it('a note has its buttons and leaves the field alone; what is being corrected survives « Later »', async () => {
    const { d, user } = await openOtto([note()]);
    const box = within(await card(/^Otto suggests a note$/));
    expect(box.getByRole('heading', { name: 'Add to your note “machines”' })).toBeVisible();
    expect(box.getByText('The Pi has 906 MB')).toBeVisible();
    expect(box.getByText('Source: free -h. Nothing is written without your consent.')).toBeVisible();
    expect(composer()).toHaveAccessibleName('Reply to the agent');
    await user.click(box.getByRole('button', { name: 'Edit' }));
    await user.type(box.getByRole('textbox'), ' of RAM');
    await user.click(box.getByRole('button', { name: 'Later' }));
    await user.click(screen.getByRole('button', { name: /Add to your note/ }));
    const again = within(await card(/suggests a note/));
    expect(again.getByRole('textbox')).toHaveValue('The Pi has 906 MB of RAM');
    await user.click(again.getByRole('button', { name: 'Add this text' }));
    await waitFor(() => expect(d.received.find(m => m.type === 'brain.answer')).toMatchObject({ task: 't00000c', choice: { yes: true, text: 'The Pi has 906 MB of RAM' } }));
  });

  it('a note answered elsewhere while it was being corrected: the text is shown', async () => {
    const { d, user } = await openOtto([note()]);
    const box = within(await card(/suggests a note/));
    await user.click(box.getByRole('button', { name: 'Edit' }));
    await user.type(box.getByRole('textbox'), ' of RAM');
    d.push({ type: 'task.updated', task: note({ state: 'done', result: 'non', updatedAt: at(50) }) });
    expect(within(await card(/^Already handled elsewhere$/)).getByText('The Pi has 906 MB of RAM')).toBeVisible();
  });

  it('a report is created, edited or ignored; the field stays the ordinary one', async () => {
    const { d, user } = await openOtto([report()]);
    const box = within(await card(/^Otto reports a problem in Ledge$/));
    expect(box.getByRole('heading', { name: 'The list jumps' })).toBeVisible();
    for (const name of ['Create the issue', 'Edit first', 'Ignore']) expect(box.getByRole('button', { name })).toBeVisible();
    expect(composer()).toHaveAccessibleName('Reply to the agent');
    await user.click(box.getByRole('button', { name: 'Ignore' }));
    await waitFor(() => expect(d.received.some(m => m.type === 'report.ignore' && m.task === 't00000d')).toBe(true));
  });
});

describe('where a request shows, and where it does not', () => {
  it('nothing asked: the chat is as before', async () => {
    await openOtto([ask({ giver: 'nova', giverName: 'Nova' })]);
    expect(document.querySelector('.rq')).toBeNull();
    expect(composer()).toHaveAccessibleName('Reply to the agent');
    expect(row(/^Otto/).closest('.st-row')).not.toHaveTextContent('waits for you');
    expect(row(/^Nova/).closest('.st-row')).toHaveTextContent('waits for you');
  });

  it('the agent’s own tool waiting for a yes goes first: y and n answer it, the request comes after', async () => {
    const { d, user } = await openOtto([ask()], { state: 'waiting_permission', pending: { kind: 'permission', text: 'npm test', source: 'hook' } });
    expect(document.querySelector('.pending-card')).not.toBeNull();
    expect(document.querySelector('.rq')).toBeNull();
    act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    await user.keyboard('y');
    await waitFor(() => expect(d.received.some(m => JSON.stringify(m).includes('accept'))).toBe(true));
    d.upsert(otto());
    await user.click(within(await card(/asks you a question/)).getByRole('button', { name: 'Later' }));
    expect(screen.getByRole('button', { name: 'Fix the flaky test? Answer' })).toBeVisible();
    // Put away, it gives way too.
    d.upsert(otto({ state: 'waiting_permission', pending: { kind: 'permission', text: 'npm run lint', source: 'hook' } }));
    await waitFor(() => expect(document.querySelector('.pending-card')).not.toBeNull());
    expect(document.querySelector('.rq')).toBeNull();
  });

  it('the row says « waits for you », the tab turns amber, Projects counts it, until it is answered', async () => {
    const { d } = await openOtto([ask()]);
    const badge = () => screen.getByRole('button', { name: 'Projects' }).querySelector('.ide-badge');
    await waitFor(() => expect(row(/^Otto/).closest('.st-row')).toHaveTextContent('waits for you'));
    expect(document.querySelector('.tab-dot.d-question')).toHaveAttribute('title', 'waits for your answer');
    expect(badge()).toHaveTextContent('1');
    expect(badge()).toHaveClass('amber');
    d.push({ type: 'task.updated', task: ask({ state: 'done', result: 'ok', updatedAt: at(50) }) });
    await waitFor(() => expect(row(/^Otto/).closest('.st-row')).not.toHaveTextContent('waits for you'));
    expect(document.querySelector('.tab-dot.d-question')).toBeNull();
    expect(badge()).toBeNull();
  });

  it('the daemon’s own notice takes the place of the card shown meanwhile: « You answered » is there once', async () => {
    const { d } = await openOtto([ask()]);
    await card(/asks you a question/);
    d.push({ type: 'task.updated', task: ask({ state: 'done', result: 'run it again', updatedAt: at(50) }) });
    await waitFor(() => expect(document.querySelectorAll('.cw .cc-card')).toHaveLength(1));
    d.threadItem('otto', { kind: 'notice', id: 'n1', at: at(55), turn: 1, notice: 'other', name: 'Ledge', task: 't00000a', text: 'Tâche « Fix the flaky test? » terminée par Ledge : run it again (ledge task show t00000a)' });
    await waitFor(() => expect(document.querySelector('[data-notice="n1"]')).not.toBeNull());
    expect(document.querySelectorAll('.cw .cc-card')).toHaveLength(1);
  });
});

describe('the words of a request', () => {
  it('move only for a choice reached by the keyboard, not for a focus nor a click', async () => {
    const moved = vi.fn(), was = Element.prototype.scrollIntoView;
    const { user } = await openOtto([ask()]);
    const [first, second] = within(await card(/asks you a question/)).getAllByRole('radio');
    Element.prototype.scrollIntoView = function () { if (this.matches('.rq-option')) moved(this); };
    try {
      act(() => first!.focus());
      await user.click(second!);
      expect(moved).not.toHaveBeenCalled();
      await user.keyboard('{ArrowUp}');
      expect(first).toHaveFocus();
      expect(moved).toHaveBeenLastCalledWith(first!.closest('label'));
    } finally { Element.prototype.scrollIntoView = was; }
  });
});

describe('a text, its images and its dictation keep their recipient', () => {
  const heard = (event: string, payload: object) => act(() => { voice.on.get(event)?.forEach(fn => fn({ session: voice.session, ...payload })); });
  const see = (id: string) => act(() => island.open!(JSON.stringify({ kind: 'task', id })));
  const later = async (name: RegExp) => within(await card(name)).getByRole('button', { name: 'Later' });
  const chips = () => document.querySelectorAll('.session-reply [data-chip]').length;
  const paste = () => fireEvent.paste(composer(), { clipboardData: { files: [new File([new Uint8Array(8)], 'shot.png', { type: 'image/png' })], items: [], types: ['Files'], getData: () => '' } });
  beforeEach(() => { voice.on.clear(); voice.stop.mockReset(); voice.cancel.mockReset(); resetVoiceStoreForTests(); });
  afterEach(() => { resetDictationPrefsForTests(); setCodecForTests(null); });
  const dictate = async (env: Env) => {
    act(() => setDictationPrefs({ enabled: true }));
    await env.user.click(await screen.findByRole('button', { name: 'Dictate' }));
    await screen.findByRole('button', { name: 'Stop dictation' });
  };

  it('« Answer » opens the request clicked, each with its own text, and Enter sends it there', async () => {
    const { d, user } = await openOtto([ask(), free()]);
    answers(d);
    await user.click(await later(/asks you a question/));
    await user.type(field(), 'In photos');
    await user.click(screen.getByRole('button', { name: 'Fix the flaky test? Answer' }));
    await card(/asks you a question/);
    expect(field()).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Which folder? Answer' }));
    await card(/asks you for/);
    expect(field()).toHaveValue('In photos');
    await user.click(field());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(sent(d).map(m => m.args)).toEqual([{ task: 't00000b', answer: 'In photos' }]));
  });

  it('the images of the message wait with it', async () => {
    setCodecForTests({ async decode() { return { width: 8, height: 6, async draw() { return { async encode(mime: 'image/webp' | 'image/jpeg') { return new Blob([new Uint8Array(10)], { type: mime }); } }; } }; } });
    const { user } = await openOtto([free()]);
    await user.click(await later(/asks you for/));
    paste();
    await waitFor(() => expect(chips()).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Which folder? Answer' }));
    await card(/asks you for/);
    expect(chips()).toBe(0);
    await user.click(await later(/asks you for/));
    expect(chips()).toBe(1);
  });

  it('a question that comes while the user dictates, before the first word, leaves them the field', async () => {
    const env = await openOtto([]);
    await dictate(env);
    env.d.push({ type: 'task.updated', task: free() });
    expect(await screen.findByRole('button', { name: 'Which folder? Answer' })).toBeVisible();
    expect(voice.stop).not.toHaveBeenCalled();
    heard('final', { text: 'run the suite' });
    expect(composer()).toHaveAccessibleName('Reply to the agent');
    expect(composer()).toHaveValue('run the suite');
  });

  it('the island’s notice ends a dictation, whose words go where they were meant to', async () => {
    const env = await openOtto([free()]);
    await env.user.click(await later(/asks you for/));
    await dictate(env);
    see('t00000b');
    await card(/asks you for/);
    await waitFor(() => expect(voice.stop).toHaveBeenCalledTimes(1));
    // Until its last words are in, the field is still the message's, and says so.
    expect(composer()).toHaveAccessibleName('Reply to the agent');
    heard('final', { text: 'run the suite' });
    await waitFor(() => expect(composer()).toHaveAccessibleName('Your answer to Otto'));
    expect(composer()).toHaveValue('');
    await env.user.click(await later(/asks you for/));
    expect(composer()).toHaveValue('run the suite');
  });

  it('« send on release »: the dictation ended by a notice is sent to the agent, not as the answer', async () => {
    const env = await openOtto([free()]);
    await env.user.click(await later(/asks you for/));
    act(() => setDictationPrefs({ sendOnRelease: true }));
    await dictate(env);
    see('t00000b');
    await waitFor(() => expect(voice.stop).toHaveBeenCalled());
    heard('final', { text: 'run the suite' });
    await waitFor(() => expect(replies(env.d)).toHaveLength(1));
    expect(sent(env.d)).toEqual([]);
  });

  it('words added to an answer that arrived: the card says that the first one did, archived too', async () => {
    const { d, user } = await openOtto([free()]);
    await user.type(field(), 'In photos');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(sent(d)).toHaveLength(1));
    fireEvent.change(field(), { target: { value: 'In photos, and tell Nova' } });
    d.push({ type: 'task.updated', task: free({ state: 'done', result: 'In photos', updatedAt: at(50) }) });
    const box = within(await card(/^Request closed$/));
    expect(box.getByText('Your first answer arrived. Your edited text stays in the field.')).toBeVisible();
    expect(field()).toHaveValue('In photos, and tell Nova');
    d.upsert(otto({ state: 'exited', archivedAt: at(51) }));
    expect(await screen.findByText('Your first answer arrived. You had then written:')).toBeVisible();
    expect(document.querySelector('.rq .nd-quote')).toHaveTextContent('In photos, and tell Nova');
  });

  it('an answer not sent is read in the card where no field is left: the session archived', async () => {
    const { d, user } = await openOtto([free()]);
    await user.type(field(), 'In photos');
    d.push({ type: 'task.updated', task: free({ state: 'dropped', updatedAt: at(50) }) });
    d.upsert(otto({ state: 'exited', archivedAt: at(51) }));
    const box = within(await card(/^Request closed$/));
    expect(box.getByText('Your answer was not sent. You had written:')).toBeVisible();
    expect(await box.findByText('In photos')).toBeVisible();
    await user.click(box.getByRole('button', { name: 'Close' }));
    expect(document.querySelector('.rq')).toBeNull();
  });
});

describe('what leads to a request', () => {
  const page = () => document.querySelector('.session-page')?.getAttribute('data-session');
  const see = (id: string) => act(() => island.open!(JSON.stringify({ kind: 'task', id })));

  it('the island’s notice opens the chat that asks, that very request unfolded, a put-away one too', async () => {
    const { user } = await openOtto([ask(), free()]);
    await user.click(within(await card(/asks you a question/)).getByRole('button', { name: 'Later' }));
    await user.click(within(await card(/asks you for/)).getByRole('button', { name: 'Later' }));
    await user.click(row(/^Nova/));
    await waitFor(() => expect(page()).toBe('local:nova'));
    see('t00000b');
    await waitFor(() => expect(page()).toBe('local:otto'));
    expect(await card(/asks you for/)).toBeVisible();
  });

  it('a notice that comes before the list of tasks waits for it', async () => {
    const env = await boot({ machines: [{ id: 'local', label: 'Local' }], projects: PROJECTS, sessions: [otto(), nova()] });
    see('t00000b');
    env.d.push({ type: 'task.updated', task: free() });
    await waitFor(() => expect(page()).toBe('local:otto'));
    expect(await card(/asks you for/)).toBeVisible();
  });

  it('a task’s place: the other side’s chat; the Atelier when nobody concerned is here; a role’s and a routine’s own pages', () => {
    const here = [otto(), nova()];
    const given = ask({ owner: 'nova', ownerName: 'Nova' });
    expect(taskPlace(given, here)).toMatchObject({ kind: 'chat', session: { id: 'nova' } });
    expect(taskPlace(given, here, 'nova')).toMatchObject({ kind: 'chat', session: { id: 'otto' } });
    expect(taskPlace(ask(), here)).toMatchObject({ kind: 'chat', session: { id: 'otto' }, request: { id: 't00000a' } });
    expect(taskPlace(ask(), [nova()])).toEqual({ kind: 'atelier' });
    expect(taskPlace(undefined, here)).toEqual({ kind: 'atelier' });
    expect(taskPlace(ask({ role: {} } as Partial<Task>), here)).toMatchObject({ kind: 'role' });
    expect(taskPlace(ask({ routine: {} } as Partial<Task>), here)).toMatchObject({ kind: 'routine' });
  });

  it('a session offline raises nothing: it cannot be answered', () => {
    const askers = askersOf([ask()]);
    expect(asksUser(otto(), askers)).toBe(true);
    expect(asksUser(otto({ offline: true }), askers)).toBe(false);
    expect(asksUser(nova(), askers)).toBe(false);
  });

  it('a role’s and a routine’s requests are not the chat’s', () => {
    expect(askersOf([ask({ role: {} } as Partial<Task>), ask({ routine: {} } as Partial<Task>)]).size).toBe(0);
  });
});

it('an OMP seat has no message field: its report is answered by its buttons all the same', async () => {
  const env = await boot({ machines: [{ id: 'local', label: 'Local' }], projects: PROJECTS, sessions: [otto({ tool: 'omp', source: 'rig', backend: undefined, rig: { seat: 'dev@demo', name: 'demo' } } as Partial<Session>)] });
  env.d.push({ type: 'task.updated', task: report() });
  act(() => island.open!(JSON.stringify({ kind: 'task', id: 't00000d' })));
  expect(within(await card(/reports a problem/)).getByRole('button', { name: 'Create the issue' })).toBeVisible();
  expect(composer()).toBeNull();
});

it('in French, the words of the mockup', async () => {
  localStorage.setItem('desktop.lang', 'fr');
  const env = await boot({ machines: [{ id: 'local', label: 'Local' }], projects: PROJECTS, sessions: [otto()] });
  env.d.push({ type: 'task.updated', task: ask({ text: 'Il échoue. Options : 1) relancer ; 2) figer l’heure. Ma recommandation : 2. C’est plus sûr.' }) });
  await env.user.click(row(/^Otto/));
  const box = within(await card(/^Otto te pose une question$/));
  expect(box.getByRole('button', { name: 'Plus tard' })).toBeVisible();
  expect(box.getByText('conseillé')).toBeVisible();
  expect(box.getByRole('button', { name: 'Envoyer ce choix' })).toBeDisabled();
  expect(field('Ta réponse à Otto')).toHaveAttribute('placeholder', 'Ou écris une autre réponse à Otto…');
  expect(row(/^Otto/).closest('.st-row')).toHaveTextContent('t’attend');
});
