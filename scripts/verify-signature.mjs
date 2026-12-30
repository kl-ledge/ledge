#!/usr/bin/env node
// Ported from kl-ledge/hold, tools/release/verify-signature.mjs (read at a2f15bc1). Here it takes the installers to check
// as arguments, and the key and version from apps/desktop/src-tauri/tauri.conf.json.

// `node scripts/verify-signature.mjs <exe>...`: checks each installer against its <exe>.sig as an installed Ledge Desktop
// will: signed by the updater's key in tauri.conf.json, and naming that version (installed Desktops have
// requireSignedVersion). A release whose signature Desktop would refuse stops here, before npm publishes anything
// (release.yml, job sign; ADR 0004).
//
// Both are minisign's, in base64: the key is `Ed`, 8 bytes of id and 32 of Ed25519; the signature `ED`, the same id and
// 64 bytes over the file's BLAKE2b-512. A second signature covers the first and the trusted comment, which names the version.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const lines = base64 => Buffer.from(base64.trim(), 'base64').toString('utf8').split(/\r?\n/);
// What comes before the 32 bytes of an Ed25519 public key in its DER form.
const ED25519_DER = Buffer.from('302a300506032b6570032100', 'hex');

/** Throws, saying why, unless `signature` is `pubkey`'s for `file` at `version`. */
export function checkSignature({ file, signature, pubkey, version }) {
  const key = Buffer.from(lines(pubkey)[1] ?? '', 'base64');
  const [, signed, comment, global] = lines(signature);
  const sig = Buffer.from(signed ?? '', 'base64');
  if (key.length !== 42) throw new Error("the updater's public key is not minisign's");
  if (sig.length !== 74 || sig.subarray(0, 2).toString() !== 'ED') throw new Error("the signature is not minisign's");
  if (!sig.subarray(2, 10).equals(key.subarray(2, 10))) throw new Error('signed by another key than the one installed Desktops know');
  const publicKey = createPublicKey({ key: Buffer.concat([ED25519_DER, key.subarray(10)]), format: 'der', type: 'spki' });
  const digest = createHash('blake2b512').update(file).digest();
  if (!verify(null, digest, publicKey, sig.subarray(10))) throw new Error("the signature is not this file's");
  const trusted = (comment ?? '').replace(/^trusted comment: /, '');
  if (!verify(null, Buffer.concat([sig.subarray(10), Buffer.from(trusted)]), publicKey, Buffer.from(global ?? '', 'base64'))) {
    throw new Error('the trusted comment was changed');
  }
  if (!trusted.split('\t').includes(`version:${version}`)) throw new Error(`the signature does not name version ${version}: ${trusted}`);
}

function main(exes) {
  if (exes.length === 0) {
    console.error('usage: node scripts/verify-signature.mjs <exe>...');
    process.exit(2);
  }
  const conf = JSON.parse(readFileSync(new URL('../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  for (const exe of exes) {
    try {
      checkSignature({ file: readFileSync(exe), signature: readFileSync(`${exe}.sig`, 'utf8'), pubkey: conf.plugins.updater.pubkey, version: conf.version });
    } catch (e) {
      console.error(`${basename(exe)}: refused, ${e instanceof Error ? e.message : e}`);
      process.exit(1);
    }
    console.log(`${basename(exe)}: signed for ${conf.version} by the updater's key`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
