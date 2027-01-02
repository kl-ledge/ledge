#!/usr/bin/env node
// Builds crates/ledge-hook for Linux x64 and puts it where the npm package ships it and `ledge setup` looks for it
// (packages/ledge/native/linux-x64/ledge-hook). Static (musl), so it runs on any distribution. Needs the Rust that
// rust-toolchain.toml pins, with its musl target: rustup target add x86_64-unknown-linux-musl
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGET = 'x86_64-unknown-linux-musl';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'packages', 'ledge', 'native', 'linux-x64', 'ledge-hook');

execFileSync('cargo', ['build', '--locked', '--profile', 'hook', '-p', 'ledge-hook', '--target', TARGET], {
  cwd: root, stdio: 'inherit',
  // Rust's own linker, with the musl start files Rust carries: the machine's `cc` may bring its own.
  env: { ...process.env, CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER: 'rust-lld' }
});
mkdirSync(dirname(out), { recursive: true });
copyFileSync(join(process.env.CARGO_TARGET_DIR ?? join(root, 'target'), TARGET, 'hook', 'ledge-hook'), out);
chmodSync(out, 0o755);
console.log(`${out}: ${execFileSync(out, ['--version'], { encoding: 'utf8' }).trim()}, ${Math.round(statSync(out).size / 1024)} KB`);
