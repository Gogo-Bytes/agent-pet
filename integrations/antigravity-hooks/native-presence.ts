import { randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { startNativeReceiver } from '../hook-runtime/native-receiver.js';
import { privatePath } from '../hook-runtime/private-activation.js';
import {
  checkedNativeProbe,
  createNativeHostProbe,
  nativePid,
  sameHost,
  validNativeIdentity,
  verifyNativeHost,
  type NativeHostIdentity,
  type NativeHostProbe,
} from '../hook-runtime/native-host.js';
import { validAntigravityHookFact } from './transport.js';
import type { AntigravityHookFact } from './normalize.js';

type Delivery = { schemaVersion: 1; hookPid: number; eventId: string; fact: AntigravityHookFact };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function parse(text: string): Delivery | null {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  return Object.keys(v).sort().join(',') === 'eventId,fact,hookPid,schemaVersion' &&
    v.schemaVersion === 1 &&
    nativePid(v.hookPid) &&
    typeof v.eventId === 'string' &&
    uuid.test(v.eventId) &&
    validAntigravityHookFact(v.fact)
    ? (v as Delivery)
    : null;
}

type Host = { identity: NativeHostIdentity; fileId: string | null; runId: string; sessions: Set<string>; seen: Set<string> };

function executableId(path: string): string | null {
  try {
    const file = lstatSync(path, { bigint: true });
    if (!file.isFile() || !(file.mode & 0o111n)) return null;
    return [file.dev, file.ino, file.uid, file.mode, file.size, file.mtimeNs].join(':');
  } catch {
    return null;
  }
}

/**
 * Normal-start ingress for Antigravity CLI hooks.
 * Antigravity hooks.json has no SessionEnd event, so host exit is detected via
 * bounded 1-second native process identity polling.
 */
export async function startAntigravityNativePresence(options: {
  token: string;
  executable: string;
  observerExecutable: string;
  probePath: string;
  onFact(delivery: { runId: string; fact: AntigravityHookFact }): void;
  onRetire(runId: string): void;
  onChange?(state: { observedHosts: number; observedSessions: number }): void;
  probe?: NativeHostProbe;
}) {
  if (![options.executable, options.observerExecutable, options.probePath].every(privatePath) ||
      options.executable === options.observerExecutable ||
      process.getuid?.() === undefined) {
    throw new Error('Invalid Antigravity native configuration');
  }
  const nativeProbe = options.probe ?? createNativeHostProbe(options.probePath);
  if (!options.probe) {
    const warm = await createNativeHostProbe(options.probePath, 3000)(process.pid);
    if (!warm || warm.uid !== process.getuid?.()) throw new Error('Native helper unavailable');
  }

  const hosts = new Map<number, Host>();
  // macOS reports agy.<timestamp>.old after an in-place update. Keep the original
  // identity for both polling and hook ancestry, only for an already verified run.
  const probe: NativeHostProbe = async pid => {
    const current = await nativeProbe(pid);
    const host = hosts.get(pid);
    if (!host?.fileId || !validNativeIdentity(current, pid) || current.executable === host.identity.executable) return current;
    const original = host.identity.executable;
    if (!current.executable.startsWith(original) || !/^\.\d+\.old$/.test(current.executable.slice(original.length))) return current;
    const pinned = { ...current, executable: original };
    return sameHost(pinned, host.identity) && executableId(current.executable) === host.fileId ? pinned : current;
  };
  const retired = new Set<string>();
  const retiredOrder: string[] = [];
  const MAX_ACTIVE_HOSTS = 32;
  const MAX_RETIRED_IDENTITIES = 64;
  let closed = false;
  let polling = false;
  let receiver: Awaited<ReturnType<typeof startNativeReceiver<Delivery>>>;

  const identityKey = (item: NativeHostIdentity) =>
    `${item.pid}:${item.uid}:${item.startSeconds}:${item.startMicroseconds}:${item.executable}`;

  const call = (fn: () => unknown) => {
    try { void Promise.resolve(fn()).catch(() => { void stop(); }); return; }
    catch { /* Fail closed if Main consumer throws synchronously. */ }
    void stop();
  };

  const publish = () => call(() => options.onChange?.({
    observedHosts: hosts.size,
    observedSessions: [...hosts.values()].reduce((count, host) => count + host.sessions.size, 0),
  }));

  const retire = (host: Host) => {
    if (hosts.get(host.identity.pid) !== host) return;
    hosts.delete(host.identity.pid);
    const key = identityKey(host.identity);
    if (!retired.has(key)) {
      retired.add(key);
      retiredOrder.push(key);
      while (retiredOrder.length > MAX_RETIRED_IDENTITIES) retired.delete(retiredOrder.shift()!);
    }
    call(() => options.onRetire(host.runId));
  };

  receiver = await startNativeReceiver<Delivery>({
    token: options.token,
    route: '/antigravity-native-presence',
    parse,
    accept: async (delivery, active) => {
      const available = () => active() && !closed;
      const identity = await verifyNativeHost({
        hookPid: delivery.hookPid,
        executable: options.executable,
        observerExecutable: options.observerExecutable,
        probe,
        active: available,
      });
      if (!identity || !available() || retired.has(identityKey(identity))) return false;

      let host = hosts.get(identity.pid);
      if (host && !sameHost(identity, host.identity)) {
        retire(host);
        publish();
        return false;
      }
      if (!host) {
        if (hosts.size >= MAX_ACTIVE_HOSTS) return false;
        host = { identity, fileId: executableId(identity.executable), runId: randomUUID(), sessions: new Set(), seen: new Set() };
        hosts.set(identity.pid, host);
      }

      const id = delivery.fact.providerSessionId;
      if (!host.sessions.has(id)) {
        if (host.sessions.size >= 32) return false;
        host.sessions.add(id);
      }
      if (host.seen.has(delivery.eventId)) return true;
      if (host.seen.size >= 1024) {
        retire(host);
        publish();
        return false;
      }
      host.seen.add(delivery.eventId);
      call(() => options.onFact({ runId: host!.runId, fact: { ...delivery.fact } }));
      if (!available()) return false;
      publish();
      return available();
    },
  });

  const interval = setInterval(() => {
    if (closed || polling) return;
    polling = true;
    void Promise.all([...hosts.values()].map(async host => {
      const checked = await checkedNativeProbe(probe, host.identity.pid);
      if (closed || hosts.get(host.identity.pid) !== host) return;
      if (!checked || !sameHost(checked, host.identity)) {
        retire(host);
        publish();
      }
    })).finally(() => { polling = false; });
  }, 1000);
  interval.unref();

  let stopping: Promise<void> | undefined;
  function stop(): Promise<void> {
    if (stopping) return stopping;
    closed = true;
    clearInterval(interval);
    const activeHosts = [...hosts.values()];
    hosts.clear();
    for (const host of activeHosts) {
      try { options.onRetire(host.runId); } catch { /* Best-effort cleanup on stop. */ }
    }
    stopping = receiver.stop();
    return stopping;
  }

  return { url: receiver.url, stop };
}
