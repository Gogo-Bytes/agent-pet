import * as fs from 'node:fs';
import { basename } from 'node:path';

/**
 * Validates a scanned Antigravity CLI (`agy`) entry without hardcoding a version allowlist.
 * Returns the resolved real executable path or null if not an eligible native `agy` binary.
 */
export function inspectAntigravityExecutable(entryPath: string): string | null {
  if (!entryPath.startsWith('/') || entryPath.length > 4096 || /[\u0000-\u001f\u007f]/u.test(entryPath)) return null;
  if (basename(entryPath) !== 'agy') return null;
  try {
    const resolved = fs.realpathSync(entryPath);
    if (!resolved.startsWith('/') || resolved.length > 4096 || /[\u0000-\u001f\u007f]/u.test(resolved)) return null;
    if (basename(resolved) !== 'agy') return null;
    const stat = fs.lstatSync(resolved);
    if (!stat.isFile() || !(stat.mode & 0o111)) return null;
    return resolved;
  } catch {
    return null;
  }
}
