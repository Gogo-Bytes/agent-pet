import { join } from 'node:path';
import type { AntigravityInstallation } from '../shared/antigravity-discovery.js';
import { inspectAntigravityExecutable } from './antigravity-executable.js';
import { InstallationDiscovery, resolveScannedExecutable } from './installation-discovery.js';
import { ReadBudget } from './pi-preflight-files.js';

export async function inspectAntigravityInstallation(
  entryPath: string,
  budget = new ReadBudget(),
): Promise<Omit<AntigravityInstallation, 'id'> | null> {
  const executable = await resolveScannedExecutable(entryPath, budget);
  if (!executable) return null;
  const verified = inspectAntigravityExecutable(entryPath) === executable;
  return {
    entryPath,
    executable,
    kind: verified ? 'native' : 'unknown',
    version: null,
    compatibility: verified ? 'verified' : 'unverified',
  };
}

export class AntigravityDiscovery extends InstallationDiscovery<AntigravityInstallation> {
  constructor(options: { home: string; guiPath: string; configDirectory?: string }) {
    const targetPath = options.configDirectory ?? join(options.home, '.gemini/config');
    super({
      ...options,
      command: 'agy',
      targetPath,
      extraEntries: [join(options.home, '.local/bin/agy')],
      inspect: inspectAntigravityInstallation,
    });
  }
}
