#!/usr/bin/env node
// Whether a change touches the island's e2e (.github/workflows/e2e.yml). Desktop's and the phone's no longer follow the
// changed files: they run at night, on a release pull request and by hand.
// The island is touched by its own folder, by every workspace package it depends on, directly or through another one (read
// from the package.json files, so a new dependency is followed without editing a list), and by the files every run depends on.
// Usage: git diff --name-only A...B | node scripts/e2e-changes.mjs   (prints island=… for $GITHUB_OUTPUT)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The island's folder. */
const ISLAND = 'apps/overlay';

/** Files every run installs or reads, and this workflow with its scripts. */
export const SHARED = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'scripts/e2e-port.ts', 'scripts/e2e-changes.mjs',
  'scripts/e2e-issue.mjs', '.github/workflows/e2e.yml'];

/** The workspace's packages by name: folder and the workspace packages it depends on. */
export function workspace(root) {
  const byName = new Map();
  for (const parent of ['packages', 'apps']) {
    for (const entry of readdirSync(join(root, parent), { withFileTypes: true })) {
      const file = join(root, parent, entry.name, 'package.json');
      if (!entry.isDirectory() || !existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, 'utf8'));
      const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies });
      byName.set(pkg.name, { dir: `${parent}/${entry.name}`, deps });
    }
  }
  return byName;
}

/** The folders an app's e2e depends on: its own, and those of its workspace dependencies, followed through. */
export function folders(byName, dir) {
  const start = [...byName.values()].find(p => p.dir === dir);
  if (!start) throw new Error(`e2e-changes: no workspace package in ${dir}`);
  const seen = new Set([dir]);
  const todo = [...start.deps];
  while (todo.length > 0) {
    const dep = byName.get(todo.pop());
    if (!dep || seen.has(dep.dir)) continue;
    seen.add(dep.dir);
    todo.push(...dep.deps);
  }
  return [...seen].sort();
}

/** Whether one of the changed files can change what the island's e2e sees. */
export function affected(files, byName) {
  const prefixes = folders(byName, ISLAND).map(f => `${f}/`);
  return files.some(f => SHARED.includes(f) || prefixes.some(p => f.startsWith(p)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const files = readFileSync(0, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
    const root = fileURLToPath(new URL('..', import.meta.url));
    process.stdout.write(`island=${affected(files, workspace(root))}\n`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
