import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deadLinks } from '../apps/site/scripts/check-links.mjs';

const origin = 'https://site.example';
const made: string[] = [];
/** Writes a small built site and returns its folder. */
function dist(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'site-links-'));
  made.push(dir);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe('the site\'s link checker', () => {
  it('accepts pages, anchors, files and other sites that resolve', () => {
    const dir = dist({
      'index.html': `<h1 id="top"></h1><a href="#top"></a><a href="/install/#phone"></a><a href="${origin}/install/"></a><a href="https://elsewhere.example/x"></a><img src="/media/a.png">`,
      'install/index.html': '<section id="phone"></section>',
      'media/a.png': ''
    });
    expect(deadLinks(dir, origin)).toEqual([]);
  });

  it('names an anchor that no element carries', () => {
    const dir = dist({ 'index.html': '<a href="#gone"></a><a href="/install/#gone"></a>', 'install/index.html': '' });
    expect(deadLinks(dir, origin)).toEqual(['index.html: #gone', 'index.html: /install/#gone']);
  });

  it('names a page, an image, a poster and a full address that do not exist', () => {
    const dir = dist({ 'fr/index.html': `<a href="/nope/"></a><img src="/media/b.png"><video poster="/media/c.png"></video><link href="${origin}/lost/">` });
    expect(deadLinks(dir, origin)).toEqual(['fr/index.html: /nope/', 'fr/index.html: /media/b.png', 'fr/index.html: /media/c.png', `fr/index.html: ${origin}/lost/`]);
  });
});
