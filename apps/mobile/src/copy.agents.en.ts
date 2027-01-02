import type { AgentsCopy } from './copy.agents';

export const agentsEn: AgentsCopy = {
  title: 'Agents',
  waiting: n => (n === 1 ? '1 agent is waiting for you' : `${n} agents are waiting for you`),
  badge: { agents: n => `${n} waiting for you`, rigs: n => `${n} waiting for you` },
  state: { waiting: 'Waiting for you', working: 'At work', free: 'Available', error: 'Error', ended: 'Ended' },
  scripts: { running: 'Script running', map: age => `Script, ${age}`, title: 'Running scripts', others: n => (n === 1 ? ', and 1 other' : `, and ${n} others`) },
  permission: 'Permission requested',
  permissionFor: what => `Permission requested: ${what}`,
  question: 'A question is waiting for you',
  ended: when => `Ended ${when}`, endedPlain: 'Ended',
  thinking: 'Thinking',
  now: 'just now',
  verb: { command: 'Command', edit: 'Edit', create: 'New file', read: 'Read', search: 'Search', message: 'Message', agent: 'Sub-agent' },
  on: (verb, file) => `${verb} ${file}`,
  woken: 'Woken by a routine',
  newSession: 'New session',
  count: n => (n === 1 ? '1 agent' : `${n} agents`),
  settings: { passkey: 'passkey to update', routineWaits: 'a routine is waiting for you', routineFailed: 'a routine failed', label: (name, why) => `${name} · ${why.join(', ')}` }
};
