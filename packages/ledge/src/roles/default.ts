// Desktop's default agent, as it told this daemon (spec 2026-12-31 §5.2): what a role free of tools runs on when none is asked.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ToolSchema, type Tool } from '@ledge/protocol';
import { paths } from '../paths.js';
import { writePrivate } from './texts.js';

const file = () => join(paths().dir, 'default-tool.json');
/** Undefined until someone chose one: never a guess. */
export function readDefaultTool(): Tool | undefined {
  try { return ToolSchema.safeParse((JSON.parse(readFileSync(file(), 'utf8')) as { tool?: unknown }).tool).data; } catch { return undefined; }
}
export const writeDefaultTool = (tool: Tool): void => writePrivate(file(), `${JSON.stringify({ tool })}\n`);
