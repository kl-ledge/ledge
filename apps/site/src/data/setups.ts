import type { Locale } from '../i18n/index.ts';

// The setups of the setup page: their order, their anchors and the commands they give. Commands are code, not copy: they
// live here once, and only the example names a reader replaces change with the language. The copy that explains them is in
// `i18n/setup.fr.ts` and `i18n/setup.en.ts`, which name a command by its key.

export type SetupId = 'windows' | 'terminal' | 'noWsl' | 'phone' | 'server' | 'relay' | 'openrig' | 'dictation' | 'update' | 'help';
export type SetupGroup = 'start' | 'further' | 'help';

export interface SetupDef {
  id: SetupId;
  group: SetupGroup;
  /** The anchor in each language: a link to one setup is sent to people, so it never changes. */
  anchor: Record<Locale, string>;
  /** Shown as a preview: not tried yet where it is meant to run. */
  preview?: true;
}

export const setups: readonly SetupDef[] = [
  { id: 'windows', group: 'start', anchor: { en: 'windows', fr: 'windows' } },
  { id: 'terminal', group: 'start', anchor: { en: 'terminal', fr: 'terminal' } },
  { id: 'noWsl', group: 'start', anchor: { en: 'no-wsl', fr: 'sans-wsl' }, preview: true },
  { id: 'phone', group: 'further', anchor: { en: 'phone', fr: 'telephone' } },
  { id: 'server', group: 'further', anchor: { en: 'server', fr: 'serveur' } },
  { id: 'relay', group: 'further', anchor: { en: 'relay', fr: 'relais' } },
  { id: 'openrig', group: 'further', anchor: { en: 'openrig', fr: 'openrig' } },
  { id: 'dictation', group: 'further', anchor: { en: 'dictation', fr: 'dictee' } },
  { id: 'update', group: 'help', anchor: { en: 'update', fr: 'mise-a-jour' } },
  { id: 'help', group: 'help', anchor: { en: 'help', fr: 'aide' } }
];

const relayUnit = `[Unit]
Description=Ledge relay
Wants=network-online.target
After=network-online.target

[Service]
ExecStart=/usr/local/bin/ledge-relay launch --data /var/lib/ledge-relay
StateDirectory=ledge-relay
StateDirectoryMode=0700
Restart=on-failure
RestartSec=5
User=ledge-relay

[Install]
WantedBy=multi-user.target`;

const both = (text: string): Record<Locale, string> => ({ en: text, fr: text });
const sshHost = (alias: string, host: string, user: string) => `Host ${alias}\n  HostName ${host}\n  User ${user}\n  IdentityFile ~/.ssh/id_ed25519`;

export const commands = {
  systemd: both('[boot]\nsystemd=true'),
  wslShutdown: both('wsl --shutdown'),
  install: both('npm i -g @paradow/ledge && ledge setup'),
  claude: both('ledge claude'),
  status: both('ledge status'),
  tui: both('ledge tui'),
  sshConfig: { en: sshHost('my-server', 'server.example.com', 'you'), fr: sshHost('mon-serveur', 'serveur.exemple.com', 'vous') },
  sshTest: { en: 'ssh my-server \'bash -lc "command -v ledge"\'', fr: 'ssh mon-serveur \'bash -lc "command -v ledge"\'' },
  relayInstall: both('sudo npm i -g @paradow/ledge-relay'),
  caddy: { en: 'relay.example.com {\n  reverse_proxy 127.0.0.1:8787\n}', fr: 'relais.exemple.com {\n  reverse_proxy 127.0.0.1:8787\n}' },
  relayLaunch: both('sudo useradd --system --no-create-home ledge-relay\nsudo install -d -m 0700 -o ledge-relay /var/lib/ledge-relay\nsudo -u ledge-relay "$(command -v ledge-relay)" launch --data /var/lib/ledge-relay'),
  relayUnit: both(relayUnit),
  relayEnable: both('sudo systemctl enable --now ledge-relay'),
  relayHealth: { en: 'curl https://relay.example.com/healthz', fr: 'curl https://relais.exemple.com/healthz' },
  setup: both('ledge setup'),
  issues: { en: 'ledge issues add github.com/you/your-repo --to orch-lead@web-dev', fr: 'ledge issues add github.com/vous/votre-depot --to orch-lead@web-dev' },
  update: both('npm i -g @paradow/ledge@latest && systemctl --user restart ledge-daemon'),
  uninstall: both('ledge uninstall'),
  wslWhich: both('wsl -l -v\nwsl --exec sh -c \'whoami; test -f ~/.ledge/token && echo token found\''),
  wslDefault: both('wsl --set-default <distribution>'),
  wslUser: { en: '[user]\ndefault=<your user>', fr: '[user]\ndefault=<votre utilisateur>' },
  port: both('Test-NetConnection 127.0.0.1 -Port 47831')
} satisfies Record<string, Record<Locale, string>>;

export type CommandId = keyof typeof commands;
export type DownloadId = 'desktop' | 'noWsl';
export type ShotId = 'phone' | 'machines' | 'dictation';

/** The captures the setup page shows, taken in Ledge Desktop. */
export const shots: Record<ShotId, string> = { phone: 'setup-phone.png', machines: 'setup-machines.png', dictation: 'setup-dictation.png' };

/** One piece of a step. Text may hold `code` between backquotes and links: `[words](#setup)` leads to a setup by its id,
 *  `[words](openrig)` or `[words](issues)` to an address of `config.ts`. */
export type Block =
  | string
  | { command: CommandId; where?: string }
  | { download: DownloadId; label: string }
  | { shot: ShotId; alt: string }
  | { summary: string; blocks: Block[] };

export interface SetupCopy {
  title: string;
  card: string;
  gives: string;
  /** What to have before starting; left out by the sections that are not setups. */
  needs?: string[];
  steps: { title: string; blocks: Block[] }[];
  check?: Block[];
  note?: string;
}
