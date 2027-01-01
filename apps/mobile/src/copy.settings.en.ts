import type { SettingsCopy } from './copy.settings';

export const settingsEn: SettingsCopy = {
  sections: { usage: 'Usage', notifications: 'Notifications', appearance: 'Appearance', projects: 'Projects', routines: 'Routines', link: 'Connection and security' },
  value: {
    usage: (harness, window, pct) => `${harness}, ${window} at ${pct}%`,
    windows: { five_hour: '5 h', seven_day: 'week', month: 'month' },
    push: { on: 'On', off: 'Off', stale: 'To turn on again', unavailable: 'Unavailable', paused: 'Paused' },
    theme: { system: 'Device theme', light: 'Light theme', dark: 'Dark theme' },
    projects: (active, all) => (active > 0 ? `${active} with agents` : all === 0 ? 'None' : all === 1 ? '1 project' : `${all} projects`),
    pcBehind: 'PC to update',
    flagged: n => (n === 1 ? '1 routine needs your attention' : `${n} routines need your attention`),
    usageAlert: 'Limit near or reached'
  },
  resetsAt: time => `resumes at ${time}`,
  resetsDay: (day, time) => `resumes ${day} at ${time}`,
  resetsOn: (date, time) => `resumes on ${date} at ${time}`,
  noAnswer: 'Your PC has not answered yet. This page will show as soon as it connects.',
  notSent: 'Your PC has not sent these settings yet.',
  tooOld: 'The Ledge version on your PC does not provide these settings. Update it.',
  here: 'On this device',
  projectOrder: 'Change the order', projectOrderDone: 'Done',
  tech: 'Technical details',
  protect: 'Protect the accepts', protectHint: 'Face ID or the passcode is asked before a high-impact command.', isProtected: 'Protected',
  pcVersionOk: v => `${v}, up to date`,
  leave: {
    title: 'Sign out?',
    body: pc => `This device forgets ${pc} and its account. To come back, you will sign in with GitHub, then link the device to the PC again.`,
    go: 'Sign out', going: 'Signing out…', cancel: 'Cancel'
  }
};
