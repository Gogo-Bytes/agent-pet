import type { ConfigurationProvider } from './configurations.js';
import type { Inspection } from './pi-preflight.js';
export type LocationSelection = string | null | { reason: 'not-directory' };
export interface ConfigurationLocationsApi {
  choose(): Promise<LocationSelection>;
  authorize(path: string): Promise<LocationSelection>;
  inspect(path: string, provider: ConfigurationProvider): Promise<Inspection | null>;
}
