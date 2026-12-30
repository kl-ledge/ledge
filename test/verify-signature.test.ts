// Ported from kl-ledge/hold, tools/release/verify-signature.test.mjs (read at a2f15bc1), to vitest.
import { createHash, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { checkSignature } from '../scripts/verify-signature.mjs';

const FILE = Buffer.from('an installer');
const ID = Buffer.from('12345678');

function keys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const text = `untrusted comment: key\n${Buffer.concat([Buffer.from('Ed'), ID, raw]).toString('base64')}\n`;
  return { privateKey, pubkey: Buffer.from(text).toString('base64') };
}

/** A .sig as Tauri writes it. */
function signature(privateKey: KeyObject, comment: string, id = ID) {
  const s = sign(null, createHash('blake2b512').update(FILE).digest(), privateKey);
  const global = sign(null, Buffer.concat([s, Buffer.from(comment)]), privateKey).toString('base64');
  const signed = Buffer.concat([Buffer.from('ED'), id, s]).toString('base64');
  return Buffer.from(`untrusted comment: s\n${signed}\ntrusted comment: ${comment}\n${global}\n`).toString('base64');
}
const COMMENT = 'timestamp:1\tfile:Ledge.Desktop_1.2.3_x64-setup.exe\tversion:1.2.3';

describe('verify-signature: an installer is checked as an installed Desktop will check it', () => {
  it("the updater's signature for this file and version passes", () => {
    const k = keys();
    expect(() => checkSignature({ file: FILE, signature: signature(k.privateKey, COMMENT), pubkey: k.pubkey, version: '1.2.3' })).not.toThrow();
  });

  it('another file, version or key is refused', () => {
    const k = keys();
    const good = { file: FILE, signature: signature(k.privateKey, COMMENT), pubkey: k.pubkey, version: '1.2.3' };
    expect(() => checkSignature({ ...good, file: Buffer.from('another') })).toThrow(/not this file's/);
    expect(() => checkSignature({ ...good, version: '1.2.4' })).toThrow(/does not name version 1\.2\.4/);
    expect(() => checkSignature({ ...good, pubkey: keys().pubkey })).toThrow(/not this file's/);
    expect(() => checkSignature({ ...good, signature: signature(k.privateKey, COMMENT, Buffer.from('87654321')) })).toThrow(/another key/);
    expect(() => checkSignature({ ...good, signature: '' })).toThrow(/not minisign's/);
  });

  it('a signature with no version (signed without --app-version) is refused', () => {
    const k = keys();
    const noVersion = signature(k.privateKey, 'timestamp:1\tfile:Ledge.Desktop_1.2.3_x64-setup.exe');
    expect(() => checkSignature({ file: FILE, signature: noVersion, pubkey: k.pubkey, version: '1.2.3' })).toThrow(/does not name version/);
  });

  it('a trusted comment changed after the signature is refused', () => {
    const k = keys();
    const text = Buffer.from(signature(k.privateKey, COMMENT), 'base64').toString().replace('version:1.2.3', 'version:9.9.9');
    expect(() => checkSignature({ file: FILE, signature: Buffer.from(text).toString('base64'), pubkey: k.pubkey, version: '9.9.9' }))
      .toThrow(/trusted comment was changed/);
  });
});
