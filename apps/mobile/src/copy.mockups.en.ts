import type { MockupsCopy } from './copy.mockups';

export const mockupsEn: MockupsCopy = {
  title: 'Mockups',
  count: n => (n === 1 ? '1 mockup' : `${n} mockups`),
  of: agent => `${agent}’s mockups`,
  own: 'From this session', project: 'From the project',
  by: who => `by ${who}`,
  on: date => date,
  place: (i, n) => `${i} of ${n}`,
  missing: 'No longer on the PC',
  more: n => (n === 1 ? 'Show the other mockup' : `Show the ${n} others`),
  loading: 'Loading the mockups…', empty: 'No mockup yet.',
  listFailed: 'The list did not arrive.', listOffline: 'Your PC is not answering. The list will come when it is back.',
  retry: 'Try again', close: 'Close', previous: 'Previous', next: 'Next',
  width: 'Width', phone: 'Phone width', computer: 'Computer width', size: 'Size', fit: 'Fit', enlarge: 'Enlarge',
  opening: 'Opening the mockup…',
  progress: (got, of) => `${got} of ${of} MB`,
  limits: 'A mockup opens on its own: its links to another page lead nowhere, and what you type in it is not kept.',
  failed: {
    tooLarge: { title: 'Too heavy for this phone', body: 'It is over 8 MB with its images. Open it on your PC.' },
    gone: { title: 'This mockup is no longer there', body: 'Its file was moved, deleted, or has just changed. If it has just changed, try again.' },
    offline: { title: 'Your PC is not answering', body: 'The mockup will open as soon as it is back.' },
    other: { title: 'The mockup did not arrive', body: 'It stopped on the way.' }
  },
  reply: agent => `Reply to ${agent}`, write: agent => `Write to ${agent}`, send: 'Send',
  notSent: 'The message did not leave. It is still in the field.',
  answerInChat: 'Answer in the chat', toChat: 'Back to the chat', toMission: 'Back to the mission', toAsk: 'Back to the request'
};
