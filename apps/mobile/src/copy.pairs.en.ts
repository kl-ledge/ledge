import type { PairsCopy } from './copy.pairs';

const s = (n: number) => (n === 1 ? '' : 's');
export const pairsEn: PairsCopy = {
  title: 'Atelier',
  counts: { working: 'at work', waiting: () => 'waiting for you', free: () => 'available' },
  working: n => `${n} at work`, calm: 'quiet',
  unassigned: 'No project',
  agents: group => `Agents of ${group}`, links: group => `Exchanges in ${group}`,
  across: 'Between projects',
  link: (a, b, n, open) => `Exchange between ${a} and ${b}: ${n === 0 ? 'no message today' : `${n} message${s(n)} today`}${open ? `, ${open} open task${s(open)}` : ''}`,
  partial: 'Only the most recent exchanges are shown.',
  pair: {
    someone: 'An agent',
    label: (a, b) => `Exchange between ${a} and ${b}`, title: (a, b) => `${a} and ${b}`, close: 'Close the exchange',
    view: 'Messages or tasks', messages: n => `Messages ${n}`.trim(), tasks: n => `Tasks ${n}`.trim(),
    loading: 'Reading the exchange…',
    empty: (a, b) => `No message between ${a} and ${b} yet.`, emptyHint: 'They will show here, live, as soon as one writes to the other.',
    noTask: 'No task between them yet.',
    failed: 'The exchange could not be read.', gone: 'One of the two agents is no longer on the PC.', offline: 'The PC is not answering: the exchange will show once it is back.',
    stale: 'Last state read: the PC is not answering.',
    retry: 'Try again', more: 'What came before is on the PC.', cut: 'The end of the text is on the PC.',
    read: 'Read all', fold: 'Show less', readOf: (name, at) => `Read all of ${name}'s message, ${at}`, foldOf: (name, at) => `Show less of ${name}'s message, ${at}`
  },
  task: {
    sections: { taken: 'In progress', open: 'Waiting', over: 'Ended' },
    state: { open: 'Waiting', taken: 'In progress', done: 'Done', refused: 'Refused', dropped: 'Dropped' },
    way: (giver, owner) => `${giver} to ${owner}`, from: (giver, owner) => `from ${giver} to ${owner}`,
    all: n => `See all ${n} ended`,
    result: 'Result', reason: 'Reason', request: 'The request', log: 'History',
    did: { give: 'given', take: 'taken', done: 'finished', refuse: 'refused', pass: 'passed on', cancel: 'cancelled', drop: 'dropped' }, changed: 'changed',
    by: name => `by ${name}`, chat: name => `${name}'s chat`, close: 'Close the task'
  }
};
