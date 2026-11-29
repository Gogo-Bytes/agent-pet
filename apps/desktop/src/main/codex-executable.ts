import { desktopExecutable } from '../../../../integrations/codex-hooks/desktop-signature.js';
import { readInstallationManifest } from './claude-executable.js';
import * as fs from 'node:fs';
import { dirname, isAbsolute, join, normalize, resolve } from 'node:path';

type CodexRelease = { kind: 'standalone' | 'app-server-daemon'; version: string };

/** Release directory metadata only. Live event delivery checks the exact executable independently. */
export function codexRelease(path: string): CodexRelease | null {
  const match = /\/packages\/(standalone|app-server-daemon)\/releases\/v?(\d+\.\d+\.\d+)(?:-(?:aarch64|x86_64)-apple-darwin)?\/(?:bin\/)?codex$/.exec(path);
  if (!match) return null;
  const [, kind, version] = match;
  return version && (kind === 'standalone' || kind === 'app-server-daemon') ? { kind, version } : null;
}

/** Revalidate a Main-owned program path. No PATH scan, execution, settings or credential reads. */
export function inspectCodexExecutable(selected: string): string | null {
  return inspectCodexPath(selected, false);
}

export function inspectCodexHostExecutable(selected: string): string | null {
  return inspectCodexPath(selected, true);
}

function inspectCodexPath(selected: string, allowDaemon: boolean): string | null {
  try {
    if (!isAbsolute(selected) || Buffer.byteLength(selected) > 4096 || /[\u0000-\u001f\u007f]/.test(selected)) return null;
    // This fixed bundle path is signature-checked during discovery, restore and live delivery.
    if (process.platform === 'darwin' && selected === desktopExecutable) {
      const stat = fs.lstatSync(selected);
      return stat.isFile() && (stat.mode & 0o111) && fs.realpathSync(selected) === selected ? selected : null;
    }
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
    if (!executable.isFile() || !(executable.mode & 0o111) || !path.endsWith('/codex')) return null;
    // Standalone distribution actually verified in isolation. Other layouts await compatibility checks.
    const release = dirname(path);
    const layout = codexRelease(path)?.kind;
    if (!layout || (layout === 'app-server-daemon' && !allowDaemon)) return null;
    const metadata = fs.lstatSync(release);
    if (!metadata.isDirectory() || (metadata.mode & 0o022)) return null;
    if (path.endsWith('/bin/codex')) {
      const pkg = readInstallationManifest(join(dirname(release), 'codex-package.json'));
      if (pkg?.variant !== 'codex' || pkg.entrypoint !== 'bin/codex') return null;
    }
    return path;
  } catch { return null; }
}

type HostResult = { executable: string } | { reason: 'host-missing' | 'host-unverified' };

/** Only consult the selected configuration's managed host when shared delivery is requested. */
export function resolveCodexHostExecutable(cli: string, configurationDirectory: string, shared: boolean,
  inspectHost: (path: string) => string | null = inspectCodexHostExecutable): HostResult {
  const exists = (path: string): boolean => { try { fs.lstatSync(path); return true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; } };
  try {
    if (!shared || cli === desktopExecutable) return { executable: cli };
    let kind: CodexRelease['kind'] = 'app-server-daemon';
    let root = join(configurationDirectory, 'packages', kind, 'current');
    if (!exists(root)) {
      const state = join(configurationDirectory, 'app-server-daemon');
      if (!['app-server.pid', 'app-server.stderr.log', 'app-server-updater.pid', 'app-server-updater.stderr.log'].some(name => exists(join(state, name)))) return { reason: 'host-missing' };
      kind = 'standalone'; root = join(configurationDirectory, 'packages', kind, 'current');
    }
    const entry = [join(root, 'bin/codex'), join(root, 'codex')].find(exists);
    if (!entry) return { reason: 'host-missing' };
    const host = inspectHost(entry);
    const packages = cli.slice(0, cli.lastIndexOf('/packages/standalone/releases/'));
    return host && host.startsWith(`${packages}/packages/${kind}/releases/`) && codexRelease(host)?.kind === kind ? { executable: host } : { reason: 'host-unverified' };
  } catch { return { reason: 'host-unverified' }; }
}
