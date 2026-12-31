# Mockups

Every visible change to Ledge starts from a mockup here that the owner approved (`AGENTS.md`, « Screens »).

- A mockup is a page, `ledge-<subject>.html`, sometimes with notes (`.md`) and a `<subject>/` folder holding its sources.
- Some pages were built from the app's components as they were then, so their `build.mjs` may no longer run. The built page still opens.
- Once a mockup has shipped, keep its page and notes, because code comments cite them. Remove the captures, except those a page, a test or a « What's up ? » clip loads.

## Read by tests and clips

Do not move or remove these without changing what reads them:

- `pasted-text/words.ts`
- `ledge-claude-auto-mode-carte-dark.png` and `ledge-claude-auto-mode-carte-light.png`
- `ledge-browser-take-control.html`
- `ledge-packs-share/apercu-lapins-dark.png` and `ledge-packs-share/apercu-lapins-light.png`
- `ledge-packs/atelier-dark.png`

## Removed files

The captures of shipped mockups, and the mockups nothing cited, were removed after commit `e2e7824b7`, which still holds them all:

```sh
git ls-tree -r --name-only e2e7824b7 docs/mockups                 # what was there
git restore --source=e2e7824b7 -- docs/mockups/<file>             # bring one back
```
