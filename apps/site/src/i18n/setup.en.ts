import type { SetupCatalogue } from './setup.fr.ts';

// The English copy of the setup page. The names it quotes are the English app's (`apps/desktop/src/i18n/en.ts`).
export const setupEn: SetupCatalogue = {
  lead: 'Pick your case. Each guide says what you need, what to type, and how to tell that it works.',
  which: 'What is your case?',
  contents: 'Contents',
  groups: { start: 'Get started', further: 'Go further', help: 'Need help' },
  needs: 'What you need',
  works: 'It works if',
  preview: 'Preview',
  copy: 'Copy',
  copied: 'Copied',
  guides: {
    windows: {
      title: 'A Windows PC with WSL',
      card: 'The usual case. Start here.',
      gives: 'The usual case. Your agents run in WSL; Ledge\'s window and the island are on Windows.',
      needs: ['Windows 10 or 11, with Windows Terminal and a WSL2 distribution.', 'In WSL: Node 22.13 or later, Git and tmux.', 'At least one agent already installed in WSL: Claude Code, Codex, Cursor Agent, Antigravity CLI or OMP.'],
      steps: [
        { title: 'Turn on systemd in WSL', blocks: ['It keeps Ledge running from the moment WSL starts. Open `/etc/wsl.conf` with `sudo` and add these lines if they are not there:', { command: 'systemd', where: '/etc/wsl.conf' }, 'Then restart WSL. This command closes everything running in it:', { command: 'wslShutdown', where: 'PowerShell' }] },
        { title: 'Install the daemon', blocks: ['In your default WSL distribution, as your own user, not root.', { command: 'install', where: 'WSL' }, 'The command hooks up your agents, keeps the hooks you already have, then starts the service. Its last line says whether Ledge Desktop will find it.'] },
        { title: 'Install Ledge Desktop', blocks: [{ download: 'desktop', label: 'Download for Windows' }, 'No administrator rights needed. The installer is not signed: if Windows shows a warning, choose "More info", then "Run anyway".'] },
        { title: 'Start your first session', blocks: [{ command: 'claude', where: 'WSL' }, 'Or `ledge codex`, `ledge cursor`, `ledge agy`. You can also press Ctrl+Alt+N from anywhere in Windows. The next time it starts, Codex asks you to review the new hooks: accept them.'] }
      ],
      check: ['The session shows in Ledge Desktop, and "Local" is connected in Settings › Machines. In WSL, this command lists your sessions:', { command: 'status', where: 'WSL' }],
      note: 'Behind a corporate proxy, run `ledge setup` from a terminal where the proxy works: the daemon picks it up. Run it again when the proxy changes.'
    },
    terminal: {
      title: 'Linux, without Windows',
      card: 'A server or a workstation, with no window.',
      gives: 'Your agents run on a Linux server or workstation, in sessions you get back to from any terminal.',
      needs: ['Node 22.13 or later, Git and tmux.', 'systemd, so that Ledge starts with the machine.', 'At least one agent installed.'],
      steps: [
        { title: 'Install Ledge', blocks: [{ command: 'install', where: 'Linux' }] },
        { title: 'Start an agent', blocks: [{ command: 'claude', where: 'Linux' }] },
        { title: 'Get back to your sessions', blocks: [{ command: 'status', where: 'Linux' }, 'The list says what each one is waiting for. `ledge attach`, followed by its id, puts you back in its terminal to answer it.'] }
      ],
      check: ['Your session is in the list, and its state changes when the agent works.'],
      note: 'To follow these agents in a window, add the machine to a PC that has Ledge Desktop: see [A server, over SSH](#server). A phone is linked from Ledge Desktop, not from this machine alone.'
    },
    noWsl: {
      title: 'Windows without WSL',
      card: 'When WSL is not allowed on your PC.',
      gives: 'A second installer, for PCs where WSL is not allowed. It brings Ledge, Node and Git, and runs Claude Code and Codex directly on Windows.',
      needs: ['Windows 10 or 11.', 'A Claude or Codex account.', 'If you have WSL, take [the usual installer](#windows) instead.'],
      steps: [
        { title: 'Install the version without WSL', blocks: [{ download: 'noWsl', label: 'Download the version without WSL' }, 'On first launch, Ledge sets itself up in your user folder. This can take a minute.'] },
        { title: 'Install an agent', blocks: ['In Settings › General, the "Agents" card installs Claude Code and Codex in your account, without administrator rights.'] },
        { title: 'Start a session', blocks: ['"New session", then sign in to your account in the session\'s terminal.'] }
      ],
      check: ['The session shows in Ledge Desktop and answers your first message.'],
      note: 'This is a preview: this version has not been validated yet on a real PC without WSL. It only launches Claude Code and Codex, and it has no MRs and PRs view.'
    },
    phone: {
      title: 'A phone or a tablet',
      card: 'Answer your agents from anywhere.',
      gives: 'Your agents, their questions and their mockups in your pocket, end-to-end encrypted.',
      needs: ['Ledge Desktop on your PC.', 'A GitHub account, the same on both sides.', 'A relay. Ledge\'s own, `app.kl-ledge.dev`, is invitation-only: without an invitation, [host your own](#relay).'],
      steps: [
        { title: 'Turn on access on the PC', blocks: ['In Settings › Mobile access, turn access on, enter the address of the relay server, then "Sign in with GitHub".'] },
        { title: 'Open the same address on the phone', blocks: ['Sign in with the same GitHub account.'] },
        { title: 'Compare the code', blocks: ['The same six-digit code must show on both screens. If it matches, "Approve" on the PC, then confirm on the phone. If it differs, deny.', { shot: 'phone', alt: 'Settings › Mobile access, with the code to compare' }] },
        { title: 'Add Ledge to the home screen', blocks: ['From the share menu or the browser\'s menu. Then turn on notifications in the app\'s Settings.'] }
      ],
      check: ['The app lists your agents, and Settings › Connection and security says "Connected".'],
      note: 'The phone acts on the PC it is linked to, not on your other machines. A GitHub account links a single PC. A linked device can do everything: if it is lost, revoke it in Settings › Mobile access.'
    },
    server: {
      title: 'A server, over SSH',
      card: 'Follow its agents from your PC.',
      gives: 'A server\'s agents next to your PC\'s, without opening a port. Up to 20 machines, yours included.',
      needs: ['On the server: Node 22.13 or later, Git, tmux and an agent.', 'An SSH key that connects from WSL without asking anything.'],
      steps: [
        { title: 'Install Ledge on the server', blocks: [{ command: 'install', where: 'Server' }] },
        { title: 'Give it an SSH alias', blocks: ['In WSL, with your own values:', { command: 'sshConfig', where: '~/.ssh/config' }] },
        { title: 'Connect a first time', blocks: ['Accept the server\'s key when SSH shows it. The command must print the path of `ledge`, without asking for a password.', { command: 'sshTest', where: 'WSL' }] },
        { title: 'Add the machine', blocks: ['In Settings › Machines, "Add a machine": a name and the alias. "Test the connection" says what is missing.', { shot: 'machines', alt: 'Settings › Machines, with a connected server' }] }
      ],
      check: ['The machine is "Connected" in Settings › Machines, and "New session" offers it.']
    },
    relay: {
      title: 'Your own relay',
      card: 'For the phone, without an invitation.',
      gives: 'The relay carries messages between your PC and your phone, and cannot read them. It fits on a small server, with no database to install.',
      needs: ['A Linux server reachable from the internet, with Node 22 or later.', 'A domain name that points to this server, and an HTTPS proxy, Caddy for example.', 'A GitHub account, to create an OAuth App.'],
      steps: [
        { title: 'Install the relay', blocks: ['The relay will run under its own account: install Node system-wide, not with nvm.', { command: 'relayInstall', where: 'Relay server' }] },
        { title: 'Put HTTPS in front', blocks: ['With Caddy, which gets the certificate by itself when ports 80 and 443 are open:', { command: 'caddy', where: 'Caddyfile' }] },
        { title: 'Create the OAuth App on GitHub', blocks: ['In GitHub, Settings › Developer settings › OAuth Apps. The Homepage URL is your relay\'s address. The callback URL is your relay\'s address followed by `/auth/github/callback`. Tick "Enable Device Flow".'] },
        { title: 'Answer the questions, once', blocks: ['The relay asks for its public address, the OAuth App\'s credentials, the GitHub account allowed in, and a contact.', { command: 'relayLaunch', where: 'Relay server' }, 'Once it runs, stop it with Ctrl+C.'] },
        { title: 'Make it a service', blocks: [{ summary: 'See the service file', blocks: [{ command: 'relayUnit', where: '/etc/systemd/system/ledge-relay.service' }, 'Put in `ExecStart` the path that `command -v ledge-relay` prints.'] }, { command: 'relayEnable', where: 'Relay server' }] },
        { title: 'Link your phone', blocks: ['Follow the steps for the [phone](#phone), with your relay\'s address.'] }
      ],
      check: ['The health address answers "ok":', { command: 'relayHealth' }],
      note: 'To let someone else in, add their numeric GitHub id, in quotes, in `/var/lib/ledge-relay/config.json`: `"allowedGithubIds": ["123", "456"]`. It is the `id` field of `https://api.github.com/users/their-login`. Then restart the relay. This file holds secrets: keep it private.'
    },
    openrig: {
      title: 'A team, with OpenRig',
      card: 'Several agents, a single board.',
      gives: 'Several agents working together, and a board to follow what you ask of them.',
      needs: ['Ledge installed on the machine where the team will run, with WSL or Linux.', 'Ledge Desktop, connected to the machine: what follows happens in its OpenRig screen.', 'OpenRig 0.8.1 or later, installed separately.'],
      steps: [
        { title: 'Install OpenRig', blocks: ['Follow its guide on [openrig.dev](openrig).'] },
        { title: 'Run Ledge\'s setup again', blocks: ['It gives OpenRig a service of its own, so that updating Ledge does not stop it.', { command: 'setup', where: 'WSL or server' }] },
        { title: 'Start it from Ledge', blocks: ['Open OpenRig in the sidebar, then "Start". "Infrastructure" says whether all is well.'] },
        { title: 'Connect Ledge', blocks: ['In Missions, "Connect Ledge to OpenRig", then "Restart OpenRig". Its questions and approvals then arrive in "Yours", on the island and on the phone.'] },
        { title: 'Choose who hands out the work', blocks: ['Optional: "Replace the kernel" puts a single coordinator, Ledge, in place of OpenRig\'s own. "Back to the kernel" undoes it all.'] },
        { title: 'Make a request', blocks: ['"+ New request": describe what you want and name the project.'] }
      ],
      check: ['Your request becomes a card in Missions, then moves to "In progress".'],
      note: 'The team can also receive a repository\'s new issues: see [Your GitHub issues](#issues).'
    },
    issues: {
      title: 'Your GitHub issues',
      card: 'An issue opens, your team takes it on.',
      gives: 'Ledge watches a repository and hands each new issue, once, to your OpenRig team. You set who can send them, when they leave and what the team must do with them.',
      needs: ['A team running with OpenRig: see [A team, with OpenRig](#openrig).', 'A repository on github.com, and `gh` signed in to your account.', 'WSL, Linux or macOS. Do it on one machine only, the team\'s: on two, each issue would leave twice.'],
      steps: [
        { title: 'Watch a repository', blocks: ['Give your repository and the agent that receives, written `member@team`:', { command: 'issues', where: 'WSL or server' }, 'Issues already open do not leave: only those opened from then on count. To hand over an older one: `ledge issues give`, the repository, then its number.'] },
        { title: 'What happens to a new issue', blocks: ['Ledge looks at the repository every 2 minutes and waits 15 minutes before acting. Then:', { terms: [
          { term: 'A bug, a task', text: 'The issue goes to the team, with your instructions and the work that already exists: PRs, branches, worktrees.' },
          { term: 'A feature request', text: 'Ledge asks you first, on the PC, the island and the phone, whether to do it now or later.' },
          { term: 'A stranger', text: 'The issue is left aside and you are told. Handing it over or not is up to you.' }
        ] }, 'Ledge itself writes nothing on GitHub: no comment, no label, no closing.'] },
        { title: 'Change a setting', blocks: ['The settings are kept in `~/.ledge/issues.json`. Do not edit that file by hand: Ledge rewrites it. Use `edit`, with only what changes:', { command: 'issuesEdit', where: 'WSL or server' }, 'Here, an issue waits 30 minutes, and only one leaves at a time. It applies at the next pass, without restarting Ledge.', { settings: {
          to: { usual: 'none, required', what: 'The agent that receives the issues.', change: 'the next issues go to the new agent. Those already handed over stay with the old one.' },
          authors: { what: 'Who can send an issue to your agents. `collaborators`: you, the repository\'s members and its collaborators.', change: 'with `all`, anyone on GitHub can give your agents work. Avoid it on a public repository.' },
          features: { what: 'The GitHub labels that make an issue a feature request, matched by how they start.', change: 'an issue with one of these labels waits for your go-ahead. With `""`, none waits any more: they all leave directly.' },
          grace: { usual: '15 minutes', what: 'How long to wait after an issue opens, so its author can correct it, close it or open their PR.', change: 'shorter, the team starts sooner. With `0`, the issue leaves at the next pass.' },
          perPass: { usual: '3 issues', what: 'How many issues are handed over at each pass, at most.', change: 'lower, the team is not flooded. The others wait for the next passes, none is lost.' },
          stale: { usual: '2 hours', what: 'How long before Ledge tells you that nobody has taken an issue it handed over.', change: 'shorter, you know sooner. The issue itself stays with the team.' },
          wake: { what: 'What to do if the team is stopped when an issue is ready. `coordinator`: the Ledge coordinator starts it again. If it is not running, you are told.', change: 'with `no`, Ledge keeps the issue and tells you. Choose it if you sometimes stop the team on purpose.' },
          checkout: { usual: 'the project\'s folder', what: 'Your local copy of the repository, where Ledge looks for branches and worktrees that already mention the issue.', change: 'set it if the repository is in none of Ledge\'s projects. Without a folder, the team is not told of that local work.' },
          paused: { usual: 'active', what: 'Pauses the watch.', change: 'nothing leaves any more. `ledge issues resume`, followed by the repository, also picks up what opened in the meantime.' }
        }, usual: 'Default:', change: 'If you change it:' }, 'A change only applies from then on. An issue already left aside or proposed stays so: hand it over with `ledge issues give`.'] },
        { title: 'Write your instructions', blocks: ['Three text files tell the team how to work. Create only the ones you want to change. This command gives their location and your current settings:', { command: 'issuesShow', where: 'WSL or server' }, { terms: [
          { term: '`bug.md`', text: 'For a bug or a task.' },
          { term: '`feature.md`', text: 'For a feature you accepted.' },
          { term: '`review.md`', text: 'When a PR already exists for the issue.' }
        ] }, { summary: 'See an example of `bug.md`', blocks: [{ command: 'issuesBug', where: 'bug.md' }, 'Ledge replaces `{number}` with the number, `{url}` with the link and `{prs}` with the PRs to review.'] }, 'Without a file, the team checks, reports to you and changes nothing before you agree. If you leave that last line out of your instructions, it may act without waiting for you. Ledge\'s safety rules stay, whatever you write.'] }
      ],
      check: ['This command shows what the team would receive for issue 42, and sends nothing:', { command: 'issuesPreview', where: 'WSL or server' }],
      note: '`ledge issues list` shows your watches, what is waiting and the problems. `ledge issues pause`, followed by the repository, suspends everything; `ledge issues rm` removes the watch.'
    },
    dictation: {
      title: 'Dictation',
      card: 'Talk to your agents, on your PC.',
      gives: 'Speak instead of typing. Whisper transcribes on your PC: no sound is recorded or sent.',
      needs: ['Ledge Desktop on Windows, and a microphone.', 'A processor with AVX2. A graphics card that supports Vulkan makes transcription faster.', '1.6 GB free for the "Accurate" model, or 490 MB for "Light".'],
      steps: [
        { title: 'Turn it on', blocks: ['In Settings › Dictation, choose the model, then turn on dictation. It downloads only once.', { shot: 'dictation', alt: 'Settings › Dictation, before turning it on' }] },
        { title: 'Speak', blocks: ['In the reply field or the launch field, hold Ctrl+Space, or click the microphone. Esc cancels.'] }
      ],
      check: ['Your sentence appears in the field while you speak.'],
      note: 'In Settings › Dictation, you also choose the microphone, the language, the shortcut and the words to spell right.'
    },
    update: {
      title: 'Update, uninstall',
      card: 'In one click, or by hand.',
      gives: 'Ledge never updates without your click, and your sessions keep running meanwhile.',
      steps: [
        { title: 'From Ledge Desktop', blocks: ['A dot on the settings button announces a new version. "Install", in Settings › General, updates the app and the connected daemons, servers included.'] },
        { title: 'By hand', blocks: ['For a machine without Ledge Desktop:', { command: 'update', where: 'WSL or server' }] },
        { title: 'Uninstall', blocks: ['On each machine, this command removes Ledge\'s hooks and its service, and leaves yours alone:', { command: 'uninstall', where: 'WSL or server' }, 'Add `--purge` to also delete `~/.ledge`, its projects and its log. Then remove the package with `npm rm -g @paradow/ledge`. If you had connected OpenRig, its service stays: `systemctl --user disable openrig-daemon.service` keeps it from starting again by itself. On Windows, uninstall Ledge Desktop from Settings › Apps.'] }
      ]
    },
    help: {
      title: 'It does not work',
      card: 'The known snags, and what to do.',
      gives: 'Start by running `ledge setup` again: its last line often says what to change.',
      steps: [
        { title: 'Ledge Desktop cannot find the daemon', blocks: ['It looks in your default WSL distribution, as its default user. Check both:', { command: 'wslWhich', where: 'PowerShell' }, 'The star must be on the distribution where you installed Ledge. Otherwise change it, then restart Ledge Desktop:', { command: 'wslDefault', where: 'PowerShell' }] },
        { title: 'WSL opens as root', blocks: ['If `whoami` answers `root`, name your user, then restart the distribution with `wsl --terminate`. This closes everything running in it.', { command: 'wslUser', where: '/etc/wsl.conf' }] },
        { title: 'The port is blocked', blocks: ['`TcpTestSucceeded` must be `True`. Otherwise look at `localhostForwarding` and `networkingMode` in `%USERPROFILE%\\.wslconfig`, then at your VPN or firewall.', { command: 'port', where: 'PowerShell' }] },
        { title: 'A server stays offline', blocks: ['In Settings › Machines, "Test" gives the cause: alias not found, key refused, server key not approved yet, Ledge missing or stopped.'] },
        { title: 'A session is read-only', blocks: ['It was started without Ledge. "Bring into Ledge" lets you answer it, for Claude Code and Codex.'] },
        { title: 'Something else', blocks: ['The daemon\'s log is in `~/.ledge/daemon.log`. Read it before you share it, then open an issue on [GitHub](issues).'] }
      ]
    }
  }
};
