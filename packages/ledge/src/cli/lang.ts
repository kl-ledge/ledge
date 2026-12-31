import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { ledgeDir } from '../paths.js';

export type Lang = 'fr' | 'en';

/** The language kept in `~/.ledge/tui.json`. `ledge tui`, removed since, wrote that file: a choice made there still holds. */
const SettingsSchema = z.object({ lang: z.enum(['fr', 'en']).optional() });
type Settings = z.infer<typeof SettingsSchema>;

/** French when the locale says so (`LC_ALL`, then `LC_MESSAGES`, then `LANG`, as gettext reads them), English otherwise. */
function defaultLang(env: NodeJS.ProcessEnv): Lang {
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || '';
  return /^fr/i.test(locale) ? 'fr' : 'en';
}

/** The saved settings; a missing, unreadable or broken file is no settings. */
function loadSettings(): Settings {
  try { return SettingsSchema.parse(JSON.parse(readFileSync(join(ledgeDir(), 'tui.json'), 'utf8'))); } catch { return {}; }
}

/** The language of the commands that speak the user's: the saved choice, else the locale. */
export function langOf(env: NodeJS.ProcessEnv, settings: Settings = loadSettings()): Lang {
  return settings.lang ?? defaultLang(env);
}
