import net from 'node:net';
import type {
  AdapterConfig,
  AdapterHandle,
  OpenSessionResult,
  ObservationSink,
  SessionObservationAdapter,
} from '@agent-pet/adapter-core';
import type { SessionObservation } from '@agent-pet/domain';
import { parsePiBridgeMessage } from './protocol.js';
import { PiSessionMapper, type SessionMapperOptions } from './session-mapper.js';

const MAX_LINE_BYTES = 64 * 1024;
const MAX_PEERS = 32;
const MAX_UNAUTHENTICATED_IDLE_MS = 1000;
const LEASE_MS = 60_000; // Four 15 s heartbeat intervals, only for peers that opt in.

type BridgeSessionOptions = Omit<SessionMapperOptions, 'namespace'> & { token: string };

export class PiBridgeSession {
  private readonly mapper: PiSessionMapper;
  constructor(private readonly options: BridgeSessionOptions) {
    this.mapper = new PiSessionMapper(options);
  }
  handle(input: unknown): void {
    const parsed = parsePiBridgeMessage(input);
    if (!parsed.ok || parsed.value.token !== this.options.token) return;
    this.mapper.handle(parsed.value);
  }
  disconnected(): void { this.mapper.disconnected(); }
}

export class PiBridgeAdapter implements SessionObservationAdapter {
  readonly provider = 'pi' as const;

  async start(config: AdapterConfig, sink: ObservationSink): Promise<AdapterHandle> {
    const endpoint = config.endpoint;
    const token = config.token;
    if (typeof endpoint !== 'string' || !endpoint || typeof token !== 'string' || token.length < 16) {
      throw new Error('pi adapter requires endpoint and a token of at least 16 characters');
    }

    const sockets = new Set<net.Socket>();
    const bridges = new Set<PiBridgeSession>();
    const sessionOwners = new Map<string, net.Socket>();
    const publish = (socket: net.Socket, observation: SessionObservation, isHello = false, disconnected = false): void => {
      const owner = sessionOwners.get(observation.sessionId);
      if (disconnected || observation.status === 'offline') {
        if (owner !== socket) return;
        sessionOwners.delete(observation.sessionId);
      } else if (isHello) {
        // Metadata can preserve an unread baseline, but only hello admits a new owner.
        sessionOwners.set(observation.sessionId, socket);
      } else if (owner !== socket) return;
      sink.publish(observation.status === 'offline' ? { ...observation, connected: false } : observation);
    };
    let stopping = false;
    let reported = 0;
    // A session switch can retire an identity and admit another in one hello.
    // Report only the final owner count, never a transient offline edge.
    function reportPresence(): void {
      if (stopping || reported === sessionOwners.size) return;
      reported = sessionOwners.size;
      try { sink.connectionChanged(reported ? 'connected' : 'disconnected', reported); }
      catch { /* An observer failure cannot interrupt peer cleanup. */ }
    }
    let stopPromise: Promise<void> | undefined;
    const server = net.createServer(socket => {
      if (stopping || sockets.size >= MAX_PEERS) { socket.destroy(); return; }
      sockets.add(socket);
      let authenticated = false;
      let lease: NodeJS.Timeout | undefined;
      socket.setTimeout(MAX_UNAUTHENTICATED_IDLE_MS, () => { if (!authenticated) socket.destroy(); });
      let buffer = '';
      const bridge = new PiBridgeSession({
        token,
        // Only accepted frames renew the lease. Raw bytes, stale sequence numbers
        // and messages for a different session must not keep this peer online.
        onActivity: requested => {
          if (lease) lease.refresh();
          else if (requested) lease = setTimeout(() => socket.destroy(), LEASE_MS).unref();
        },
        publishDisconnected: observation => publish(socket, observation, false, true),
        publish: (observation, isHello) => { if (!stopping && !socket.destroyed) publish(socket, observation, isHello); },
        connectionChanged: state => {
          if (stopping) return;
          if (state === 'connected' && !socket.destroyed) {
            authenticated = true;
            // Old extensions may be silent indefinitely after hello.
            socket.setTimeout(0);
          }
        },
      });
      bridges.add(bridge);
      socket.setEncoding('utf8');
      socket.on('data', chunk => {
        if (stopping || socket.destroyed) return;
        buffer += chunk;
        if (Buffer.byteLength(buffer, 'utf8') > MAX_LINE_BYTES * 2) {
          socket.destroy();
          return;
        }
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (Buffer.byteLength(line, 'utf8') > MAX_LINE_BYTES) {
            socket.destroy();
            return;
          }
          if (line) {
            try { bridge.handle(JSON.parse(line)); } catch { /* malformed input is isolated */ }
            reportPresence();
          }
          newline = buffer.indexOf('\n');
        }
      });
      socket.on('close', () => {
        clearTimeout(lease);
        sockets.delete(socket);
        try { bridge.disconnected(); } catch { /* observer failures cannot retain a closed peer */ }
        bridges.delete(bridge);
        reportPresence();
      });
      socket.on('error', () => socket.destroy());
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(endpoint, () => {
        server.off('error', reject);
        resolve();
      });
    });

    return {
      stop() {
        if (stopPromise) return stopPromise;
        stopping = true;
        let cleanupFailed = false;
        // Install the shared promise before publishing cleanup: sinks may reenter stop().
        stopPromise = new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
          .then(() => {
            if (reported) sink.connectionChanged('disconnected', 0);
            if (cleanupFailed) throw new Error('pi observer cleanup failed');
          });
        for (const bridge of bridges) {
          try { bridge.disconnected(); } catch { cleanupFailed = true; }
        }
        sessionOwners.clear();
        for (const socket of sockets) socket.destroy();
        return stopPromise;
      },
    };
  }

  async openSession(): Promise<OpenSessionResult> {
    return { status: 'unsupported' };
  }
}
