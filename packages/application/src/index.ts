import {
  acknowledgeBubble,
  applyObservation,
  createSessionState,
  type SessionObservation,
  type SessionState,
} from '@agent-pet/domain';
import type {
  OpenSessionResult,
  SessionObservationAdapter,
  SessionRef,
} from '@agent-pet/adapter-core';

export type BubbleRef = SessionRef & { notificationId: number };

export type AgentPetApplication = {
  observe(observation: SessionObservation): void;
  snapshot(): SessionState;
  subscribe(listener: (snapshot: SessionState) => void): () => void;
  acknowledgeResult(notificationId: number): void;
  acknowledgeAndOpen(session: BubbleRef): Promise<OpenSessionResult>;
};

export function createApplication(
  adapters: readonly SessionObservationAdapter[],
): AgentPetApplication {
  const adaptersByProvider = new Map(adapters.map((adapter) => [adapter.provider, adapter]));
  let state = createSessionState();
  const listeners = new Set<(snapshot: SessionState) => void>();
  function publish(): void {
    for (const listener of listeners) listener(state);
  }
  function acknowledgeResult(notificationId: number): void {
    const bubble = state.bubbles.find(item => item.notificationId === notificationId && item.unread);
    if (!bubble) return;
    state = acknowledgeBubble(state, bubble.sessionId);
    publish();
  }

  return {
    observe(observation) {
      state = applyObservation(state, observation);
      publish();
    },

    snapshot() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    acknowledgeResult,
    async acknowledgeAndOpen({ notificationId, ...session }) {
      const record = state.sessions[session.sessionId];
      if (!record || record.provider !== session.provider ||
          !state.bubbles.some(item => item.sessionId === session.sessionId && item.notificationId === notificationId)) {
        return { status: 'not-found' };
      }
      acknowledgeResult(notificationId);
      const adapter = adaptersByProvider.get(session.provider);

      if (!adapter?.openSession) {
        return { status: 'unsupported' };
      }

      return (await adapter.openSession(session)) ?? { status: 'unsupported' };
    },
  };
}
