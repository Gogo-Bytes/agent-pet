import { randomBytes } from 'node:crypto';
import type { SessionObservation } from '../../packages/domain/src/index.js';
import type { NativeHostProbe } from '../hook-runtime/native-host.js';
import { createAntigravityObservations } from './observations.js';
import { startAntigravityNativePresence } from './native-presence.js';

/**
 * Main composition boundary for Antigravity CLI passive observation.
 * No Antigravity launch, config edit or Renderer filesystem access here.
 */
export async function startAntigravityNormalBridge(options: {
  configurationId: string;
  executable: string;
  observerExecutable: string;
  probePath: string;
  name(): string;
  publish(observation: SessionObservation): void;
  onChange?(state: { observedHosts: number; observedSessions: number }): void;
  probe?: NativeHostProbe;
}) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(options.configurationId)) {
    throw new Error('Invalid Antigravity configuration identity');
  }
  const token = randomBytes(32).toString('hex');
  const live = new Map<string, ReturnType<typeof createAntigravityObservations>>();
  const presence = await startAntigravityNativePresence({
    ...options,
    token,
    onFact: ({ runId, fact }) => {
      let observations = live.get(runId);
      if (!observations) {
        observations = createAntigravityObservations(options);
        live.set(runId, observations);
      }
      observations.accept({ runId, fact });
    },
    onRetire: runId => {
      const observations = live.get(runId);
      live.delete(runId);
      observations?.stop();
    },
  });
  const activation = JSON.stringify({
    schemaVersion: 1,
    provider: 'antigravity',
    configurationId: options.configurationId,
    executable: options.executable,
    observerExecutable: options.observerExecutable,
    url: presence.url,
    token,
  }) + '\n';
  if (Buffer.byteLength(activation) > 8192) {
    await presence.stop();
    throw new Error('Antigravity activation too large');
  }
  return { activation, stop: presence.stop };
}
