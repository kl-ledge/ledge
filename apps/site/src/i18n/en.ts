import type { Catalogue } from './fr.ts';
import { setupEn } from './setup.en.ts';

// The English copy: the same meaning as the French, in plain product English. The English page serves the English captures
// (public/media/en), so the labels it quotes are the English app's ("New session", "Allow").
export const en: Catalogue = {
  meta: {
    home: {
      title: 'Ledge, the workshop for your coding agents',
      description: 'A workshop for all your coding agents, on your PC and your servers. You see what each one is doing, and you answer its requests without opening its terminal.'
    },
    install: {
      title: 'Install Ledge, step by step',
      description: 'Install Ledge on Windows, WSL or Linux, pair a phone, add a server, host your own relay, connect OpenRig: what to type, and how to tell that it works.'
    },
    imageAlt: 'The Ledge Desktop workshop: the agents in their zones, by project'
  },
  nav: {
    label: 'Main navigation',
    inLedge: 'In Ledge',
    openrig: 'OpenRig',
    everywhere: 'Everywhere',
    install: 'Install',
    language: 'Language'
  },
  hero: {
    titleLines: ['Your agents work.', 'Ledge tells you when', 'it\'s your turn.'],
    lead: 'A workshop for all your coding agents, on your PC and your servers. You see what each one is doing, and you answer its requests without opening its terminal.',
    setups: 'Every setup',
    agentsLabel: 'Supported agents',
    notchLabel: 'The Ledge island: it comes out when Otto is waiting for your approval and shows the request, then a card says that a session has finished',
    desktopVideoLabel: 'The Ledge Desktop workshop on video: the agents work, Otto asks for approval and turns red, it writes to Nova, Bix finishes, then Otto goes back to work',
    phoneVideoLabel: 'Ledge on the phone, on video: a question gets its answer, a command is allowed, then a rig\'s request is settled in the Rigs tab'
  },
  states: {
    label: 'The states of an agent',
    title: 'One glance is enough: an agent\'s light says what it is waiting for.',
    approval: { title: 'Your approval', text: 'It wants to run a command or apply a plan.' },
    question: { title: 'A question', text: 'It needs you to choose before it can go on.' },
    working: { title: 'Working', text: 'It is making progress. Nothing to do but follow its thread.' },
    idle: { title: 'Available', text: 'It has finished its turn and is waiting for your next instruction.' }
  },
  showcase: {
    title: 'A day in Ledge',
    tabsLabel: 'Moments of the day',
    scrollHint: 'Swipe to see the whole screen.',
    launch: {
      tab: 'Launch',
      text: 'A first message, typed or dictated, then the agent, its model, the project and the machine. The session joins its project.',
      media: 'New session: the project, the agent, the model and the first message'
    },
    decide: {
      tab: 'Decide',
      text: 'When an agent asks for approval, allow it, deny it, or deny it and say what to do instead. Your decision stays in the thread, and you change Claude Code\'s mode under the reply field.',
      media: 'A session on video: Otto\'s thread moves forward, the approval request arrives, "Allow" is clicked, the command runs and the tests pass'
    },
    review: {
      tab: 'Review',
      text: 'An agent\'s thread on one side, its changes on the other, file by file. Split the screen as you would in a code editor.',
      media: 'Otto\'s thread on the left, its changes on the right with the diff of a file'
    },
    browser: {
      tab: 'Take control',
      text: 'The agent is stuck on a sign-in page? Take control in its browser, sign in, hand it back. It carries on, and what you type goes neither into the thread nor into a log. For the agents on this PC, once the browser\'s live view is on.',
      media: 'An agent\'s browser on video: the page asks to sign in, "Take control" is clicked, the visitor signs in, hands control back and the agent carries on'
    },
    packs: {
      tab: 'Make it yours',
      text: 'A pack changes the colours, the mascots and the scenery of the workshop. Install one from the gallery, or share yours: images and colours, never code.',
      media: 'Packs on video: the gallery opens, a pack is installed and the workshop changes scenery'
    }
  },
  openrig: {
    title: 'A whole team, with OpenRig.',
    lead: 'OpenRig makes several agents work as a team. Say what you want: Ledge hands the request to the right team, and a single card follows it to the result. When an agent needs you, you answer from the card.',
    videoLabel: 'Missions on video: a request becomes a card, several agents work on it, one of them asks a question, the answer is sent from the card, then the card moves to Delivered',
    phoneAlt: 'The same rig on the phone: its five seats, its permissions, its topology and its queue',
    missions: { term: 'Missions', text: 'One request, one card, from "Yours" to "Delivered". Questions, approvals and the final report are all there.' },
    topology: { term: 'Topology', text: 'Who leads whom, and the tasks in flight. One click on an agent to wake it, write to it or change its model.' },
    specs: { term: 'Specs', text: 'Your teams\' recipes. Launch one, copy it, or bring a team back to its recipe.' },
    infrastructure: { term: 'Infrastructure', text: 'The state of OpenRig on one screen: start it, repair it, back it up, update it.' },
    note: 'OpenRig is installed separately. Ledge drives it, it does not replace it.',
    link: 'Connect OpenRig',
    issues: {
      title: 'Your GitHub issues come in by themselves.',
      text: 'Ledge watches a repository and hands each new issue to your team. You choose who can send them, how long to wait and the instructions.',
      steps: [
        { term: 'An issue opens', text: 'Ledge sees it, and leaves its author time to correct it.' },
        { term: 'A feature? You decide', text: 'Now or later, from the PC, the island or the phone.' },
        { term: 'The team takes it on', text: 'With your instructions, and the work that already exists.' }
      ],
      alt: 'Missions: four GitHub issues, one per column, from "Yours" to "Delivered"',
      link: 'Set up the watch'
    }
  },
  talk: {
    title: 'Your agents talk to each other.',
    lead: 'An agent finds another one with {who} and writes to it with {send}, even on another machine: {remote}. Ledge delivers the message at the recipient\'s next free moment, without interrupting it.',
    left: {
      testsPass: '● The overlay tests pass.',
      tellNova: '● I\'ll tell Nova, who is waiting for this to rebase.',
      send: '● Bash(ledge send nova "The tests pass, you can rebase")',
      waiting: '  ⎿ Waiting: Nova is working.',
      delivered: '  ⎿ Delivered to Nova.'
    },
    right: {
      fixing: '• I\'m fixing the fleet\'s ssh reconnection.',
      running: '  ◦ pnpm vitest run fleet/reconnect',
      passed: '  ✓ 12 tests pass',
      fixed: '• Reconnection fixed.',
      message: '✉ Otto\nThe tests pass, you can rebase',
      ack: '• Got it. I\'m rebasing on main.'
    },
    captions: {
      apart: 'Otto and Nova each work on their own.',
      writes: 'Otto writes to Nova.',
      waits: 'Nova is busy: the message waits.',
      turnEnds: 'Nova finishes its turn.',
      delivers: 'Ledge delivers the message to Nova.',
      carriesOn: 'Nova carries on.'
    },
    pause: 'Pause',
    play: 'Play',
    replay: 'Replay',
    legend: '{amber}, Ledge\'s commands.',
    legendAmber: 'In amber'
  },
  also: {
    title: 'And meanwhile, Ledge takes care of the rest.',
    groups: [
      {
        title: 'Your sessions',
        items: [
          { term: 'Archive, resume', text: 'An archived session resumes later in the same conversation, with another model if you like.' },
          { term: 'Context handoff', text: 'Context almost full? The session writes a brief, and a new one picks up where it stops.' },
          { term: 'Dictation', text: 'Hold Ctrl+Space and speak. Your voice is transcribed on your PC, nothing is sent.' },
          { term: 'Sub-agents', text: 'Those at work stay above the reply field. One click opens their thread.' },
          { term: 'Several windows', text: 'Split to the right or down, or detach tabs onto another screen.' },
          { term: 'Readable terminals', text: 'Every command in your shells is marked: passed, failed, how long it took, and one click to run it again.' }
        ]
      },
      {
        title: 'The work',
        items: [
          { term: 'MRs and PRs', text: 'GitHub and GitLab: the pipeline, the failing job, "ask the agent to fix it", merge.' },
          { term: 'Mockups', text: 'Those of a session or a mission open in Ledge, with their captures.' },
          { term: 'Tasks and decisions', text: 'An agent hands a task to another one, or puts a decision to you that waits for your answer.' },
          { term: 'GitHub issues', text: 'Ledge watches a repository and hands new issues to your OpenRig team. A feature request waits for your go-ahead first.' },
          { term: 'Routines', text: 'An instruction typed into a session at set times: a briefing at 8, a review on Friday.' },
          { term: 'Your notes', text: 'Markdown notes that the agents read, and that they can offer to correct.' }
        ]
      },
      {
        title: 'Your machines',
        items: [
          { term: 'Your servers too', text: 'Up to 20 machines, WSL included, by their SSH alias and without opening a single port.' },
          { term: 'One repository, one project', text: 'The same repository on two machines is filed in a single project.' },
          { term: 'Quotas', text: 'The limits of your Claude Code, Codex, Cursor and Antigravity CLI accounts, with a warning before you hit the wall.' }
        ]
      },
      {
        title: 'To your taste',
        items: [
          { term: 'Packs', text: 'A public gallery, a .zip to give away, and a guide to make your own.' },
          { term: 'Themes and languages', text: 'Light or dark, in English or in French.' },
          { term: 'Quiet', text: 'Sounds are set by category, and "Do not disturb" keeps the island closed.' }
        ]
      }
    ]
  },
  everywhere: {
    title: 'The request reaches you wherever you are.',
    terminal: {
      title: 'In a terminal',
      text: '{tui} opens the same Ledge in a WSL tab, on a server over SSH or in a tmux pane. One key is enough to answer.',
      spriteAlt: 'Ledge in a terminal, in eleven frames: the overview with two requests, "y" allows Otto, a digit answers Luna\'s question, Iris\'s terminal moves forward, its thread opens, then "New session"',
      play: 'Play the demo',
      pause: 'Pause the demo',
      frames: {
        overview: 'Two sessions are waiting for you.',
        approve: '"y" allows Otto: it goes back to work.',
        next: 'Tab moves to the next one: Luna asks a question.',
        answer: 'A digit answers. Nobody is waiting any more.',
        down: '"j" moves down to Iris: its terminal, live.',
        progress: 'Iris makes progress: it fixes the header image.',
        green: 'Lighthouse is green again.',
        thread: 'Enter opens the session\'s thread.',
        back: 'Back to the overview.',
        newSession: 'New session: an instruction, an agent, a project.',
        allWorking: 'Everyone is working.'
      }
    },
    notch: {
      title: 'At the top of the screen',
      text: 'The island, on Windows. An approval request arrives there right away, with its two answers. The rest passes there one card at a time: a notice closes by itself, a question waits for your answer. You keep typing where you were.',
      videoLabel: 'The island on video: an approval request arrives right away and "Allow" is clicked, then a card says that Bix has finished its turn, then a rig\'s urgent question gets its answer on the spot'
    },
    phone: {
      title: 'In your pocket',
      text: 'An app to add to your home screen, end-to-end encrypted. Decide, follow a session, launch one, merge a PR, run your rigs. Anything that commits you asks for Face ID or your fingerprint.',
      sessionsAlt: 'The Sessions tab: the list by project, the filters and the "New" button',
      videoLabel: 'The app on video: Sessions, a question answered in its thread, a command allowed, Bix\'s thread, then a rig\'s request settled in Rigs',
      forgeAlt: 'The MRs and PRs tab: three open requests with the state of their pipeline'
    }
  },
  security: {
    title: 'Nothing without your click.',
    lead: 'Ledge suggests, you decide. And nobody else can decide for you.',
    local: { term: 'Everything stays with you', text: 'The daemon only listens on {ip}. Your servers are reached through your own SSH, and your voice is transcribed on your PC.' },
    relay: { term: 'The relay reads nothing', text: 'Only encrypted messages travel between the PC and the phone. You can host the relay yourself.' },
    pairing: { term: 'A code to compare', text: 'A device gets access to nothing until you have checked the same six-digit code on both screens.' },
    hooks: { term: 'Your agents stay free', text: 'Ledge adds itself to their hooks and always hands control back. Without it, your sessions carry on as before.' }
  },
  install: {
    title: 'Settle in.',
    requirements: 'The usual case: Windows 10 or 11 with WSL2, Node 22.13 or later, Git and tmux, and at least one agent already installed.',
    daemon: { title: 'The daemon, in WSL', text: 'Hooks up your agents and starts the service.' },
    desktop: { title: 'Ledge Desktop, on Windows', download: 'Download for Windows', text: 'The island and the window, in a single app.' },
    session: { title: 'Your first session', text: 'Or "New session" in Ledge Desktop.' },
    more: 'Another case, or what comes next?',
    links: {
      phone: 'Link a phone',
      server: 'Add a server',
      relay: 'Host your own relay',
      terminal: 'Linux, without Windows',
      openrig: 'A team with OpenRig',
      issues: 'Hand over your GitHub issues',
      dictation: 'Turn on dictation',
      update: 'Update, uninstall',
      help: 'It does not work'
    }
  },
  setup: setupEn,
  footer: {
    tagline: 'Ledge {version}. A new way to work with your agents.',
    tour: 'Guided tour',
    news: 'What\'s new',
    github: 'GitHub'
  }
};
