import type { ChatCopy } from './copy.chat';

export const chatEn: ChatCopy = {
  since: age => `for ${age}`,
  more: 'Read more', less: 'Show less',
  to: name => `to ${name}`,
  message: (from, to) => `Message from ${from}${to ? ` ${to}` : ''}`,
  yours: to => `Your message${to ? ` ${to}` : ''}`,
  command: c => `Command ${c}`,
  notDelivered: 'Not delivered', sending: 'Sending…', held: machine => `Waiting: ${machine} cannot be reached`,
  details: 'Details',
  actions: n => (n === 1 ? '1 action' : `${n} actions`),
  now: name => `${name} right now`,
  advised: 'recommended',
  answerTo: name => `Reply to ${name}…`,
  facts: { label: 'Good to know', context: 'Context', branch: 'Branch', folder: 'Folder', project: 'Project', limit: (tool, window) => `${tool} ${window} limit` },
  percent: n => `${n}%`,
  full: pct => `Context ${pct}% full`
};
