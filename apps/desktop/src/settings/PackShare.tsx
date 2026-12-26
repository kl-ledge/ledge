import { useEffect, useState, type JSX } from 'react';
import { GALLERY_URL, type PackManifest, type PackProblem } from '@ledge/protocol';
import { Button } from '@ledge/ui/ui/Button';
import { Icon, ICONS } from '@ledge/ui/ui/icons';
import { useI18n } from '../i18n/lang';
import { sharePack, usePacks, type WearableEntry } from '../packs/store';
import { openFolder, openUrl } from '../tauri/bridge';
import { Dialog, GUIDE_URL, WARN } from './PackFile';

/** « Partager dans la galerie… », in the ⋯ menu of a pack made here. */
export const SHARE = ['M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7', 'M16 6l-4-4-4 4', 'M12 2v13'];

/** A pack shares to the gallery when the daemon can, and when it does not already come from it: installed from the gallery, or
 *  received as a .zip of one, whose `pack.json` carries the gallery's author (step 3, complement 1 of the mockup). */
export const canShare = (p: WearableEntry, share: boolean): boolean => share && p.from !== 'gallery' && !p.manifest.author;

type Themes = 'both' | 'dark' | 'light' | 'none';
const themesOf = ({ palette }: PackManifest): Themes => (palette?.dark && palette.light ? 'both' : palette?.dark ? 'dark' : palette?.light ? 'light' : 'none');
/** Today on this PC, as the request says it: `2026-12-26`. */
const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const folderOf = (path: string): string => path.replace(/[\\/][^\\/]*$/, '') || path;

type Step = { kind: 'confirm'; checked: { images: number; bytes: number } | 'checking' | 'unknown' }
  | { kind: 'blocked'; problems: PackProblem[] } | { kind: 'gallery' } | { kind: 'sent'; file: string; path?: string; url: string };

/** The share window (docs/mockups/ledge-packs-share.md, « Étape 3 — Partage »): Ledge checks the pack, the sharer agrees to the
 *  gallery's rules and its CC BY 4.0 licence, then Ledge writes the .zip in Downloads and opens the gallery's prefilled request. */
export function ShareDialog({ pack, onClose }: { pack: WearableEntry; onClose(): void }): JSX.Element {
  const { t } = useI18n();
  const a = t.settings.appearance, f = a.packFile, s = a.packShare;
  const { version } = usePacks();
  const [step, setStep] = useState<Step>({ kind: 'confirm', checked: 'checking' });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = pack.manifest.name, themes = themesOf(pack.manifest);

  const answered = (got: Awaited<ReturnType<typeof sharePack>>): got is Extract<NonNullable<typeof got>, { images: number }> => {
    if (got === null) { setError(f.noAnswer); return false; }
    if ('gallery' in got) { setStep({ kind: 'gallery' }); return false; }
    if ('problems' in got) { setStep({ kind: 'blocked', problems: got.problems }); return false; }
    setError(null);
    return true;
  };
  // The check runs once, when the window opens.
  useEffect(() => {
    let live = true;
    void sharePack(pack.id, true).then(got => {
      if (!live) return;
      if (answered(got)) setStep({ kind: 'confirm', checked: { images: got.images, bytes: got.bytes } });
      else if (got === null) setStep({ kind: 'confirm', checked: 'unknown' });
    });
    return () => { live = false; };
  }, [pack.id]);

  const go = async () => {
    setBusy(true);
    const got = await sharePack(pack.id, false);
    setBusy(false);
    if (!answered(got)) return;
    const file = got.file ?? `${pack.id}.zip`;
    const body = s.request({ name, id: pack.id, images: got.images, size: f.size(got.bytes), themes: s.requestThemes[themes], version, date: today(), file });
    const url = `${GALLERY_URL}/issues/new?template=pack.yml&title=${encodeURIComponent(s.requestTitle(name))}&pack=${encodeURIComponent(body)}`;
    void openUrl(url);
    setStep({ kind: 'sent', file, url, ...(got.path ? { path: got.path } : {}) });
  };

  const bad = <span className="pk-lead bad"><Icon d={WARN} size={18} /></span>, lead = <span className="pk-lead"><Icon d={SHARE} size={18} /></span>;
  if (step.kind === 'gallery') return (
    <Dialog title={s.blockedTitle(name)} onClose={onClose} lead={bad} foot={<><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{f.close}</Button></>}>
      <p>{s.fromGallery}</p>
    </Dialog>
  );
  if (step.kind === 'blocked') return (
    <Dialog title={s.blockedTitle(name)} onClose={onClose} lead={bad}
      foot={<><button type="button" className="pk-link" onClick={() => openUrl(GUIDE_URL)}>{f.guide}</button><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{f.close}</Button></>}>
      <p>{step.problems.length > 1 ? s.blockedMany : s.blockedOne}</p>
      <ul className="pk-why">{step.problems.map((p, i) => <li key={i}>{a.packReasons[p.reason](p.where ?? 'pack.json')}</li>)}</ul>
    </Dialog>
  );
  if (step.kind === 'sent') return (
    <Dialog title={s.sentTitle} onClose={onClose} lead={lead} foot={<><span className="pk-sp" /><Button size="sm" variant="primary" onClick={onClose}>{f.close}</Button></>}>
      <ol className="pk-steps done">
        <li><span className="pk-tick"><Icon d={ICONS.check.d} size={12} /></span><div>{s.sentZip(step.file)}{step.path && <Button size="sm" variant="ghost" onClick={() => void openFolder(folderOf(step.path!))}>{s.showFile}</Button>}</div></li>
        <li><span className="pk-tick"><Icon d={ICONS.check.d} size={12} /></span><div>{s.sentGithub}<Button size="sm" variant="ghost" onClick={() => void openUrl(step.url)}>{s.reopen}</Button></div></li>
        <li><span className="pk-num">3</span><div><strong>{s.sentDrop(step.file)}</strong></div></li>
      </ol>
      <p className="pk-muted">{s.sentNext}</p>
    </Dialog>
  );
  const checked = step.checked;
  return (
    <Dialog title={s.title(name)} onClose={onClose} lead={lead} error={error}
      foot={<><span className="pk-muted">{s.account}</span><span className="pk-sp" /><Button size="sm" variant="ghost" onClick={onClose}>{f.cancel}</Button>
        <Button size="sm" variant="primary" disabled={!agree || busy || checked === 'checking'} onClick={() => void go()}>{s.go}</Button></>}>
      <h3>{s.checked}</h3>
      {checked === 'checking' ? <p className="pk-loading"><span className="pk-spin" />{s.checking}</p>
        : checked !== 'unknown' && <ul className="pk-checks">
          <li><Icon d={ICONS.check.d} size={13} />{s.checkRead}</li>
          <li><Icon d={ICONS.check.d} size={13} />{s.checkImages(checked.images, f.size(checked.bytes))}</li>
          <li><Icon d={ICONS.check.d} size={13} />{s.checkThemes[themes]}</li>
        </ul>}
      <h3>{s.rulesTitle}</h3>
      <ul className="pk-rules">
        <li>{s.licence} <button type="button" className="pk-link pk-inline" onClick={() => openUrl(s.licenceUrl)}>CC BY 4.0</button> {s.licenceMore}</li>
        <li>{s.rule1}</li><li>{s.rule2}</li><li>{s.rule3}</li>
      </ul>
      <label className="pk-check pk-agree"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />{s.agree}</label>
      <h3>{s.stepsTitle}</h3>
      <ol className="pk-steps">
        <li><span className="pk-num">1</span><div>{s.step1(`${pack.id}.zip`)}</div></li>
        <li><span className="pk-num">2</span><div>{s.step2}</div></li>
        <li><span className="pk-num">3</span><div>{s.step3}</div></li>
      </ol>
    </Dialog>
  );
}
