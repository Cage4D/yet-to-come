import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The scoped key lives in one file on Home. It is never logged. */
export function loadKey(): string {
  const file = join(homedir(), '.config/ytc/env');
  if (!process.env.SPRITES_TOKEN && existsSync(file)) process.loadEnvFile(file);
  return process.env.SPRITES_TOKEN ?? '';
}
