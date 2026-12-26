// The packs gallery's robot, from a checkout of Ledge (docs/mockups/ledge-packs-share.md, step 2). The gallery repository's workflow
// runs it with tsx; it answers in JSON on stdout and leaves GitHub (comments, branches, pull requests) to the workflow.
//   tsx scripts/gallery-robot.ts request <event.json> <work>
//     reads the request of a GitHub `issues` event, downloads its one .zip and checks it: <work>/result.json, and the pack unpacked
//     in <work>/pack/<id>/ for its previews.
//   tsx scripts/gallery-robot.ts accept <work> <gallery checkout> <previews folder> <YYYY-MM-DD>
//     writes the accepted pack, its previews and its line of index.json into the gallery's checkout.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkSubmission, download, prepareAcceptance, readRequest } from '../src/gallery/robot.js';

const [command, ...args] = process.argv.slice(2);
const say = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);

async function request(eventFile: string, work: string): Promise<void> {
  const event = JSON.parse(await readFile(eventFile, 'utf8')) as { issue?: { number?: number; body?: string | null; user?: { login?: string } } };
  const issue = event.issue?.number ?? 0, login = event.issue?.user?.login ?? '';
  const { zips, about } = readRequest(event.issue?.body ?? '');
  const base = { issue, author: `@${login}`, ...(about ? { about } : {}) };
  await rm(work, { recursive: true, force: true });
  let result: Record<string, unknown>;
  if (zips.length !== 1) result = { ...base, ok: false, zips: zips.length };
  else {
    try {
      const zip = await download(zips[0]!);
      await writeFile(join(await ensure(work), 'submitted.zip'), zip);
      const checked = await checkSubmission(zip, join(work, 'pack'));
      result = checked.ok
        ? { ...base, ok: true, id: checked.id, name: checked.manifest.name, folder: checked.folder, images: checked.images, bytes: checked.bytes }
        : { ...base, ok: false, problems: checked.problems };
    } catch (e) { result = { ...base, ok: false, download: (e as Error).message }; }
  }
  await writeFile(join(await ensure(work), 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  say(result);
}

async function ensure(dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  return dir;
}

async function accept(work: string, gallery: string, previews: string, date: string): Promise<void> {
  const result = JSON.parse(await readFile(join(work, 'result.json'), 'utf8')) as { ok: boolean; issue: number; author: string; about?: string };
  if (!result.ok) throw new Error('the request was refused: nothing to accept');
  const prepared = await prepareAcceptance({ zip: await readFile(join(work, 'submitted.zip')), author: result.author, issue: result.issue, date, ...(result.about ? { about: result.about } : {}), gallery, previews, work: join(work, 'accept') });
  say(prepared);
  if (!prepared.ok) process.exitCode = 2;
}

if (command === 'request' && args.length === 2) await request(args[0]!, args[1]!);
else if (command === 'accept' && args.length === 4) await accept(args[0]!, args[1]!, args[2]!, args[3]!);
else { process.stderr.write('usage: gallery-robot.ts request <event.json> <work> | accept <work> <gallery> <previews> <YYYY-MM-DD>\n'); process.exitCode = 64; }
