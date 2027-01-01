import type { MissionsCopy } from './copy.missions';

export const missionsEn: MissionsCopy = {
  title: 'OpenRig',
  view: { legend: 'What OpenRig shows', missions: 'Missions', teams: 'Teams' },
  columns: { mine: 'Yours', waiting: 'Waiting', running: 'Running', delivered: 'Delivered' },
  columnsLabel: 'Columns', columnLabel: (name, n) => `${name}, ${n === 1 ? '1 mission' : `${n} missions`}`,
  empty: 'Nothing here for now.',
  loading: 'Reading the missions…',
  kinds: {
    question: 'Question', permission: 'Permission', team_choice: 'Team choice', blocked: 'Blocked', held: 'Planned wait', stalled: 'No activity',
    unclaimed: 'To be taken', working: 'Running', delivered: 'Delivered', denied: 'Refused', canceled: 'Canceled'
  },
  ask: { question: 'Question', permission: 'Permission', team_choice: 'Team choice', update: 'News', parked: 'Waiting for you' },
  sent: { answered: 'Answer sent', allowed: 'Allowed once', refused: 'Refused', woken: 'Wake-up sent', lifted: 'Wait lifted' },
  resuming: who => `Waiting for ${who} to resume.`,
  silent: who => `${who} shows no sign of activity.`,
  notStarted: who => `${who} has not started yet.`,
  late: (who, age) => `${who} has not taken your request for ${age}.`,
  deniedFact: what => `Auto mode refused: ${what}`,
  waitsFor: what => `Waits for: ${what}`, wakeAt: time => `Wakes at ${time}`, nobody: 'Nobody works on it.',
  result: 'Result',
  news: n => (n === 1 ? '1 update' : `${n} updates`),
  cut: 'Incomplete card: a part is not shown here.',
  partial: 'Partial read: some missions may be missing.',
  states: {
    absent: { title: 'OpenRig is not installed', body: pc => `Install it on ${pc} to give missions to teams of agents.` },
    stopped: { title: 'OpenRig is stopped', body: 'The missions go on once it starts again.', start: 'Start OpenRig', last: 'Last known missions' },
    unreachable: { title: 'OpenRig does not answer', body: 'What is shown is the last known state.' },
    failed: { title: 'The missions could not be read', retry: 'Try again' }
  },
  detail: {
    back: 'Back to the missions', close: 'Close the mission', label: 'Mission',
    tabs: { activity: 'Activity', tasks: 'Tasks', agents: 'Agents', deliverables: 'Deliverables' }, tabsLabel: 'Mission details',
    loading: 'Reading the mission…', offline: 'The PC does not answer.', unavailable: 'The PC did not answer.', gone: 'This mission is no longer on the board.',
    unknown: 'The details could not be read.', retry: 'Try again',
    partial: 'Part of the details is missing: OpenRig did not report everything.',
    now: 'Right now', news: 'News', noNews: 'No news for now.', allNews: n => `Show all ${n} news`,
    request: 'First request', followups: 'Additions', yourAnswer: at => `Your answer · ${at}`, noRequest: 'No linked request.',
    unseen: 'new', report: title => `Read the report: ${title}`, reportCut: 'The end of the report is not shown here.',
    lead: who => `Lead · ${who}`, you: 'You'
  },
  events: {
    gave: (title, to) => `Gives “${title}” to ${to}.`, handed: title => `Gives “${title}”.`,
    asks: question => `Asks you: “${question}”`, answered: text => `You answer: “${text}”`,
    allowed: 'You allow this command once.', refused: 'You refuse the command.', wrote: (to, text) => `To ${to}: “${text}”`
  },
  tasks: {
    groups: { mine: 'Yours', running: 'Running', waiting: 'Waiting', ended: 'Done' },
    state: { mine: 'yours', running: 'running', waiting: 'waiting', done: 'done', canceled: 'canceled' },
    empty: 'No task for now.', more: n => `Show the ${n} done`, noText: 'Nothing more about this task.'
  },
  agents: { empty: 'No agent on this mission for now.', noSession: 'No session seen on this PC', open: who => `Open ${who}’s session` },
  outs: {
    empty: 'Nothing delivered for now.',
    kind: { branch: 'Branch', pr: 'Pull request', ci: 'CI', review: 'Review', evidence: 'Evidence' },
    state: { open: 'Open', merged: 'Merged', closed: 'Closed without merging', passed: 'Passed', failed: 'Failed', unverified: 'Not checked' },
    mockups: n => (n === 1 ? '1 mockup' : `${n} mockups`), mockupsWhere: 'To open on the PC.'
  },
  need: {
    count: (kind, i, n) => `${kind} ${i} of ${n}`,
    many: (i, n) => `Ask ${i} of ${n}`, prev: 'Previous ask', next: 'Next ask',
    recommended: 'advised', allowOnce: 'Allow once', refuse: 'Refuse',
    unknown: 'The exact command is not fully known here.', runner: 'The agent does not give the exact command: you can refuse here, or answer on the PC.',
    written: who => `${who} describes the action in its own words: there is no exact command.`,
    whole: 'Read the whole ask', maybe: t => `Maybe settled already: OpenRig could not read everything again since ${t}.`,
    answer: 'Your answer', loading: 'The question is on its way…', inSession: 'The answer is given in its session.',
    denied: 'Auto mode refused', reason: r => `Reason: ${r}`, noAsk: who => `${who} did not ask you anything: its turn stopped on this refusal.`,
    openSession: who => `Open ${who}’s session`, writeBelow: who => `Write to ${who} below to say what to do.`,
    sentTo: who => `Answer sent to ${who}.`, active: 'The buttons are active.'
  },
  write: {
    to: who => `Write to ${who}`, recipient: 'Recipient', send: 'Send', offline: 'The PC does not answer',
    sending: 'Sending…', told: who => `Sent to ${who}.`, failed: why => `Not sent: ${why}.`, unsent: 'Not sent: the PC does not answer.',
    uncertain: 'May have been sent: check before sending again.',
    stuck: who => `${who} waits for a permission: answer it before writing.`,
    again: 'Send again anyway', relaunch: 'Relaunch the mission', relaunchField: 'A new request linked to this one…', relaunchSend: 'Relaunch', relaunched: 'Mission relaunched.', cancel: 'Cancel'
  },
  request: {
    open: 'New request', title: 'New request', sub: 'Ledge picks the agent who takes it', close: 'Close',
    field: 'Your request', placeholder: 'Describe what you want to get', send: 'Send the request', sent: 'Request sent. Its card comes to the board.'
  },
  errors: {
    untypable: 'the agent waits for an answer in its terminal, or its prompt takes no text', not_found: 'the mission or the agent is no longer there', unreachable: 'OpenRig does not answer',
    conflict: 'these words were used already, send them again', unavailable: 'this PC cannot do it now', openrig_stopped: 'OpenRig is stopped', refused: 'OpenRig refused',
    seat_stopped: 'this agent is stopped', no_coordinator: 'no coordinator to take the request', no_lead: 'this mission has no lead', invalid: 'the text is not accepted'
  },
  teams: {
    count: n => (n === 1 ? '1 agent' : `${n} agents`), coordinator: 'Coordinator',
    handling: n => (n === 1 ? 'Gives out 1 request' : `Gives out ${n} requests`),
    upkeep: 'Rig upkeep', upkeepOf: rig => `Upkeep of the rig ${rig}`, permissions: 'Permissions', snapshot: 'Last snapshot', none: 'none',
    restart: 'Restart', stop: 'Stop the rig', start: 'Start', whole: 'Topology, queue and seats', infra: 'OpenRig on this PC', talk: who => `Talk to ${who}`,
    empty: 'No team for now.', loading: 'Reading the teams…', failed: 'The teams could not be read.'
  }
};
