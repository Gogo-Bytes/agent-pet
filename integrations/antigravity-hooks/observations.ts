import { randomUUID } from 'node:crypto';
import type { CompanionFacts, ObservationCapabilities, SessionObservation, SessionStatus } from '../../packages/domain/src/index.js';
import type { AntigravityHookFact } from './normalize.js';

type Session = {
  id: string;
  revision: number;
  connected: boolean;
  ended: boolean;
  status: SessionStatus;
  workId?: string;
  capabilities: ObservationCapabilities;
};

type Run = { retired: boolean; sessions: Map<string, Session> };

/**
 * Main-private observation mapper for Antigravity CLI hooks.
 * Maps SessionStart / PreInvocation / Stop into standard Agent Pet behaviors without tool chatter.
 * Native conversationIds remain private and are replaced with random aliases.
 */
export function createAntigravityObservations(options: {
  publish(observation: SessionObservation): void;
  name(): string;
  now?: () => Date;
}) {
  const runs = new Map<string, Run>();
  let closed = false;

  const emit = (runId: string, session: Session, extra?: { baseline?: boolean; facts?: CompanionFacts }) => {
    try {
      const observation: SessionObservation = {
        provider: 'antigravity',
        sessionId: session.id,
        providerSessionId: session.id,
        processInstanceId: runId,
        agentName: options.name(),
        status: session.status,
        connected: session.connected,
        observedAt: (options.now?.() ?? new Date()).toISOString(),
        revision: ++session.revision,
        ...(session.workId ? { workId: session.workId } : {}),
        ...(extra?.baseline ? { baseline: true } : {}),
        capabilities: { ...session.capabilities },
        facts: extra?.facts ?? { activities: [], waitingForInput: false },
      };
      const result: unknown = options.publish(observation);
      void Promise.resolve(result).catch(() => {});
    } catch {
      /* Observation publishing is best-effort and must never affect the observed Agent. */
    }
  };

  const admitVerifiedSession = (runId: string, providerSessionId: string): Session | undefined => {
    if (closed) return undefined;
    let run = runs.get(runId);
    if (run?.retired) return undefined;
    const existing = run?.sessions.get(providerSessionId);
    if (existing) return existing;
    if ((!run && runs.size >= 32) || (run && run.sessions.size >= 32)) return undefined;
    const session: Session = {
      id: randomUUID(),
      revision: 0,
      connected: true,
      ended: false,
      status: 'idle',
      capabilities: {},
    };
    if (!run) {
      run = { retired: false, sessions: new Map() };
      runs.set(runId, run);
    }
    run.sessions.set(providerSessionId, session);
    emit(runId, session, { baseline: true });
    return session;
  };

  return {
    admitVerifiedSession,
    accept({ runId, fact }: { runId: string; fact: AntigravityHookFact }): void {
      if (closed) return;
      const run = runs.get(runId);
      if (run?.retired) return;
      if (fact.kind === 'session-started') {
        admitVerifiedSession(runId, fact.providerSessionId);
        return;
      }
      const session = run?.sessions.get(fact.providerSessionId) ?? admitVerifiedSession(runId, fact.providerSessionId);
      if (!session || session.ended) return;

      if (fact.kind === 'invocation-started') {
        if (fact.invocationNum === 0 || session.status !== 'working' || !session.workId) {
          session.workId = randomUUID();
          session.status = 'working';
          emit(runId, session);
        }
        return;
      }

      if (fact.kind === 'turn-stopped') {
        if (fact.continuationActive || !fact.fullyIdle) return;
        if (fact.terminationReason === 'NO_TOOL_CALL') {
          session.workId ??= randomUUID();
          session.status = 'completed';
          emit(runId, session);
          return;
        }
        if (fact.terminationReason === 'ERROR') {
          session.workId ??= randomUUID();
          session.status = 'error';
          emit(runId, session);
          return;
        }
        if (fact.terminationReason === 'USER_CANCELED') {
          session.status = 'idle';
          session.capabilities.cancelled = 'supported';
          emit(runId, session, {
            facts: { activities: [], waitingForInput: false, occurrence: { id: randomUUID(), kind: 'cancelled' } },
          });
          return;
        }
        session.status = 'idle';
        emit(runId, session);
      }
    },
    retire(runId: string): void {
      const run = runs.get(runId);
      if (!run) {
        if (runs.size < 32) runs.set(runId, { retired: true, sessions: new Map() });
        return;
      }
      if (run.retired) return;
      run.retired = true;
      for (const session of run.sessions.values()) {
        if (!session.connected) continue;
        session.connected = false;
        session.ended = true;
        session.status = 'offline';
        emit(runId, session);
      }
    },
    stop(): void {
      if (closed) return;
      closed = true;
      for (const [runId, run] of runs) {
        run.retired = true;
        for (const session of run.sessions.values()) {
          if (!session.connected) continue;
          session.connected = false;
          session.ended = true;
          session.status = 'offline';
          emit(runId, session);
        }
      }
      runs.clear();
    },
  };
}
