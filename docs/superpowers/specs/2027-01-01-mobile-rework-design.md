# Ledge on the phone and the tablet: the rework

Approved by the owner on a clickable mockup, 2027-01-01. That mockup holds real conversations, so it stays out of the repository;
`docs/mockups/ledge-mobile-rework.html` is its copy with made-up data, and comes with the last lot.

## Goal

The owner opens the phone to see how the agents are doing, answer their questions, then read their chat. Today an agent's text is
hard to read, its state is unclear, mockups cannot be opened, the Atelier is behind Desktop's, and pull requests are of no use there.

The app, its link, its encryption, pairing, passkeys, push and update stay as they are. The screens are redone one by one.

## Decisions

1. Three tabs, **Agents**, **Atelier**, **OpenRig**, on the phone and in the tablet's rail. Réglages is apart: an icon in the
   phone's Agents header, the rail's last item. The Atelier now exists on the phone too.
2. **Agents** is grouped by project: a banner « n agents t'attendent », then in each project those who wait, those at work, the free
   ones. A row shows the question, or the agent's last sentence and what it is doing. A raw command shows as « Commande ».
3. No checklist and no progress steps, anywhere.
4. Pull and merge requests leave the app. Old `#/prs` addresses lead to Agents. The daemon keeps answering older phones.
5. **Chat**: the state on one line under the name, what the agent does now at the end of the thread, actions folded, other
   agents' messages as bubbles and events as the chat cards of `feat/chat-cards` (one shared reading), opening at the start of the last message (or on the open question). 17 px text, no bubble for the agent. No
   state banner.
6. **Mockups** open from the chat: the real page, phone or computer width, with the reply field under it.
7. **Atelier**: a tap on an agent opens its chat (beside the map on a tablet), with no panel in between. A tap on the link between
   two agents opens « Messages / Tâches ». No Tâches tab.
8. **OpenRig › Missions**: Desktop's board (À toi, En attente, En cours, Livré). A card has no agents on it. Its detail has
   Activité (with the first request), Tâches, Agents and Livrables. An agent opens its session; back returns to that tab. Several
   questions show one at a time, « 1 sur 3 », with their captures above the choices.
9. **OpenRig › Équipes**: the seats by rig, the rig's upkeep folded.
10. Finished tasks are folded: the last three, then « Voir les n terminées ».
11. **Réglages**: six sections (Usage, Notifications, Apparence, Projets, Routines, Connexion et sécurité), each row with its
    current value. Every setting there today keeps a place.
12. What the mockup only answers with a message (edit a project, open a routine, restart the daemon, « Nouvelle session ») keeps
    today's screen in the new style.

## « T'attend » for a question in plain text

The daemon already estimates it: `Session.asks`, set when a reply ends with a question to the user (`asksUser`), cleared by the
user's next prompt. Desktop's Atelier uses it. It was only withheld from the phone. So the phone gets it, with the question's text,
and both fronts agree. It gives the state and the row's text. It sends **no** push notification and does not count in the app
icon's badge: a missed question is better than a false alarm.

## Mockups: the security boundary

- The relay carries sealed frames only, as today. It sees neither a name nor a byte of a page.
- The phone never sends a path. A list gives each file an opaque key, valid for that device and while its channel lives; the daemon
  resolves it again when it is opened, with the same checks as the local server (real path inside the served folder, known types).
- A page is sent in pieces the phone asks for one by one, with a size limit said in words when it is passed.
- The daemon puts the page's own relative images, styles and scripts inside it. Nothing is fetched from the network, by the daemon
  or by the page. A file that only a script names at run time is not found: a known limit.
- The app's CSP (`script-src 'self'`) is inherited by `srcdoc` and `blob:` frames, so a mockup's scripts would not run there, and
  that CSP must not be loosened. The page goes in a frame of its own, `/mockup-frame.html`, with its own CSP
  (`packages/protocol/src/mockupFrame.ts`): `sandbox allow-scripts`, `default-src 'none'`, inline code and `data:`/`blob:` only,
  `connect-src 'none'`, `frame-ancestors 'self'`. That gives it an opaque origin: no storage, no cookie, no access to the app.
- The app's `<iframe>` has **no** `sandbox` attribute: a browser loads a sandboxed frame without the service worker, so the relay would
  supply the page each time, outside the accepted build, and a hostile one could read the mockup. The frame comes from the accepted
  build, and the service worker sets its headers itself. On a page no worker controls yet (first visit, forced reload) it comes from the
  relay with the same headers, as the app itself does then.
- The frame draws nothing when its origin is not opaque (served without its headers: a dev server, a misconfigured relay). It puts the
  mockup in a second frame, `sandbox="allow-scripts"`, which `default-src 'none'` keeps from being navigated anywhere, the relay included.
- The app accepts from the outer frame's window nothing but « ready », once; the outer frame listens to the app alone. What the mockup
  posts to either is ignored. The app never uses what the frame says as content, an address or an action.
- The frame also carries `Connection-Allowlist: ()`, which closes what a content policy does not cover (verified in Chromium 161).
- Accepted limit (the owner's decision, 2027-01-01): Safari and Firefox do not have that header, and a mockup's scripts run there all the same, with
  no button to press first. There a mockup can send out its own content, what is typed in it and the phone's network address; never the app's
  data nor its keys, which the sandbox keeps from it in every browser.
- What stays possible everywhere: using the phone's processor. So a mockup is the work of an agent of the person's, shown apart, never a page to
  trust with a secret.

## Versions

A phone and a PC update apart. Each new read is announced by a flag in `snapshot.daemon`. Without it, the screen says the PC must be
updated, or keeps what an older PC can feed (Rigs, its requests). New server messages are not strict; new fields are optional.

## Errors and empty states

Every read has a timeout and a visible state: loading, « PC injoignable » with the last known state, refused, too large, gone. An
empty column or project says so in words.

## Checks

Vitest for each model, screen and daemon read. Playwright captures at 390×844, 820×1180 and 1180×820, light and dark, compared with
the mockup. Touch targets of 44 px. Text at 200 %, reduced motion, VoiceOver names. Security review of the mockup path by someone who
did not write it. All data in tests, captures and the clip is made up.
