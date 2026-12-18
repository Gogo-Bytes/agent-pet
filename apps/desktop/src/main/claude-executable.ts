import * as fs from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, resolve } from 'node:path';

export type ClaudeExecutableKind = 'npm' | 'native' | 'homebrew';

// Layout admission is not evidence that a hook has delivered an event.
export function supportedClaudeNpmManifest(record: Record<string, unknown>): boolean {
  return record.name === '@anthropic-ai/claude-code' &&
    !!record.bin && typeof record.bin === 'object' && (record.bin as Record<string, unknown>).claude === 'bin/claude.exe';
}

export function isClaudeNativePath(resolved: string, home = homedir()): boolean {
  const prefix = join(home, '.local/share/claude/versions') + '/';
  if (!resolved.startsWith(prefix)) return false;
  const relative = resolved.slice(prefix.length);
  return relative.length > 0 && !relative.includes('/');
}

export function isClaudeHomebrewPath(resolved: string): boolean {
  return /^\/(?:opt\/homebrew|usr\/local)\/Caskroom\/claude-code(?:@latest)?\/[^/]+\/claude$/.test(resolved);
}

export function claudeExecutableKind(resolved: string, home = homedir()): ClaudeExecutableKind | null {
  if (resolved.endsWith('/bin/claude.exe')) {
    const record = readInstallationManifest(join(dirname(dirname(resolved)), 'package.json'));
    return record && supportedClaudeNpmManifest(record) ? 'npm' : null;
  }
  if (isClaudeNativePath(resolved, home)) return 'native';
  if (isClaudeHomebrewPath(resolved)) return 'homebrew';
  return null;
}

// Interrupt first shipped in 2.1.335. Unknown versions retain the base plan.
export function supportsClaudeInterrupt(executable: string): boolean {
  const kind = claudeExecutableKind(executable);
  const version = kind === 'npm' ? readInstallationManifest(join(dirname(dirname(executable)), 'package.json'))?.version :
    kind === 'native' ? basename(executable) : kind === 'homebrew' ? basename(dirname(executable)) : undefined;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  return major > 2 || major === 2 && (minor > 1 || minor === 1 && patch >= 335);
}

/** Explicit selection only. No execution, settings or credential reads. */
export function inspectClaudeExecutable(selected: string, home = homedir()): string | null {
  try {
    if (!isAbsolute(selected) || Buffer.byteLength(selected) > 4096 || /[\u0000-\u001f\u007f]/.test(selected)) return null;
    let path = normalize(selected), links = 0, steps = 0;
    // Walk links ourselves so both link expansion and directory work are bounded.
    for (;;) {
      let current = '/', replaced = false;
      const parts = path.split('/').filter(Boolean);
      for (let index = 0; index < parts.length; index++) {
        if (++steps > 128) return null;
        current = join(current, parts[index]!);
        const stat = fs.lstatSync(current);
        if (stat.uid !== 0 && stat.uid !== process.getuid?.()) return null;
        if (stat.isSymbolicLink()) {
          if (++links > 8) return null;
          path = resolve(dirname(current), fs.readlinkSync(current), ...parts.slice(index + 1));
          replaced = true; break;
        }
        const sticky = stat.uid === 0 && !!(stat.mode & 0o1000);
        if ((stat.mode & 0o022) && !sticky) return null;
        if (index < parts.length - 1 && !stat.isDirectory()) return null;
      }
      if (!replaced) break;
    }
    const executable = fs.lstatSync(path);
    if (!executable.isFile() || !(executable.mode & 0o111)) return null;
    return claudeExecutableKind(path, home) ? path : null;
  } catch { return null; }
}

/** Call only for a fixed manifest beneath an already checked installation directory. */
export function readInstallationManifest(manifestPath: string): Record<string, unknown> | null {
  try {
    const before = fs.lstatSync(manifestPath);
    if (!before.isFile() || before.isSymbolicLink() || before.size > 65536 || before.nlink !== 1 ||
        (before.uid !== 0 && before.uid !== process.getuid?.()) || (before.mode & 0o022)) return null;
    const fd = fs.openSync(manifestPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      const same = (stat: fs.Stats) => stat.dev === before.dev && stat.ino === before.ino && stat.size === before.size &&
        stat.mtimeMs === before.mtimeMs && stat.ctimeMs === before.ctimeMs;
      if (!same(fs.fstatSync(fd))) return null;
      const buffer = Buffer.alloc(65537);
      const count = fs.readSync(fd, buffer, 0, buffer.length, 0);
      if (count > 65536 || !same(fs.fstatSync(fd)) || !same(fs.lstatSync(manifestPath))) return null;
      const value: unknown = JSON.parse(buffer.subarray(0, count).toString('utf8'));
      return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}
