import { randomUUID } from 'node:crypto';
import type { CompanionFacts, ObservationCapabilities, SessionObservation } from '../../packages/domain/src/index.js';
import type { CodexHookFact } from './normalize.js';
export const CODEX_FEEDBACK_MS = 2000;
const MAX_TURNS = 256;
type Session = {
  id: string; revision: number; connected: boolean; ended: boolean; saturated: boolean;
  approval?: boolean; turn?: string; replyTurn?: string; work?: string; compactedTurn?: string; interrupted: boolean; turns: Set<string>; tools: Set<string>;
  requests: Map<string, number>; activeRequest?: string; attempt?: number; outcome?: NonNullable<SessionObservation['requestOutcome']>;
  capabilities: ObservationCapabilities; feedback?: CompanionFacts; timer?: ReturnType<typeof setTimeout>;
};
type Run = { retired: boolean; sessions: Map<string, Session> };
/** Main-private adapter, called only after independent run binding. No Agent control.
 * Multiple sessions in one host remain independent. Native IDs never enter shared state.
 * Submission, approval and Stop are not proof of execution, waiting or successful completion.
 */
export function createCodexObservations(options: {
  publish(observation: SessionObservation): void; name(): string; now?: () => Date;
}) {
  const runs = new Map<string, Run>();
  let closed = false;
  const clear = (session: Session) => {
    clearTimeout(session.timer); delete session.timer; delete session.feedback;
  };
  const emit = (runId: string, session: Session) => {
    try {
      const observation: SessionObservation = {
        provider: 'codex', sessionId: session.id, providerSessionId: session.id, processInstanceId: runId,
        agentName: options.name(), status: session.approval ? 'approval_requested' : session.activeRequest ? 'working' : session.replyTurn ? 'replied' : 'unknown', connected: session.connected,
        ...(session.outcome && { requestOutcome: session.outcome }),
        ...(session.attempt && { requestAttempt: session.attempt }),
        observedAt: (options.now?.() ?? new Date()).toISOString(), revision: ++session.revision,
        ...(session.work ? { workId: session.work } : {}), capabilities: { ...session.capabilities },
        facts: session.feedback ?? { activities: [], waitingForInput: false },
      };
      // A broken consumer cannot interrupt timer/session cleanup or affect the observed Agent.
      const result: unknown = options.publish(observation); void Promise.resolve(result).catch(() => {});
    } catch { /* Observation publishing is best effort; never control the Agent on consumer failure. */ }
  };
  const feedback = (runId: string, session: Session, facts: CompanionFacts) => {
    clear(session); session.feedback = facts;
    // Install before publishing: a synchronous subscriber may stop or retire us.
    session.timer = setTimeout(() => {
      if (closed || !session.connected || session.ended) return;
      clear(session); emit(runId, session);
    }, CODEX_FEEDBACK_MS);
    session.timer.unref?.(); emit(runId, session);
  };
  // Submissions may still be blocked. Replace a reply only once the next
  // request or tool result confirms activity, including same-turn continuations.
  const resumeAfterReply = (session: Session) => {
    if (!session.replyTurn) return false;
    delete session.replyTurn; session.work = randomUUID();
    return true;
  };
  const endActivity = (session: Session) => {
    if (session.activeRequest) session.outcome = 'unconfirmed';
    delete session.activeRequest; delete session.approval;
    clear(session);
  };
  const disconnect = (runId: string, session: Session) => {
    endActivity(session); session.connected = false; session.ended = true; emit(runId, session);
  };
  const admitVerifiedSession = (runId: string, providerSessionId: string, turnId?: string) => {
    if (closed) return;
    let run = runs.get(runId);
    if (run?.retired || run?.sessions.has(providerSessionId) ||
        (!run && runs.size >= 32) || (run && run.sessions.size >= 32)) return;
    const session: Session = { id: randomUUID(), revision: 0, connected: true, ended: false,
      saturated: false, interrupted: false, turns: new Set(), tools: new Set(), requests: new Map(), capabilities: {} };
    if (turnId) { session.turn = turnId; session.turns.add(turnId); session.work = randomUUID(); }
    if (!run) { run = { retired: false, sessions: new Map() }; runs.set(runId, run); }
    run.sessions.set(providerSessionId, session); emit(runId, session);
  };
  return {
    /** Native ingress only: fresh OS ancestry verification can admit a missed startup.
     * This is an unknown baseline, never a synthetic SessionStart or task success.
     */
    admitVerifiedSession,
    resumeDesktopSession(runId: string, fact: CodexHookFact): boolean {
      const run = runs.get(runId);
      const session = run?.sessions.get(fact.providerSessionId);
      if (closed || run?.retired || !session?.ended || fact.childId) return false;
      // SessionStart can be missing after unarchiving. Only a first sampling
      // attempt in an unseen turn can substitute for an explicit resume.
      const explicit = fact.kind === 'session-started' && fact.source === 'resume';
      if (!explicit && (fact.kind !== 'model-request' || fact.phase !== 'started' || fact.attempt !== 1 ||
          session.saturated || session.turns.size >= MAX_TURNS || session.turns.has(fact.turnId))) return false;
      session.ended = false; session.connected = true; session.interrupted = false;
      delete session.turn; delete session.attempt; delete session.outcome;
      // Keep the original identity, unread reply and turn history. For a
      // new request, accept() immediately publishes working without an idle flash.
      if (explicit) emit(runId, session);
      return true;
    },
    accept({ runId, fact }: { runId: string; fact: CodexHookFact }): void {
      if (closed || fact.childId) return;
      let run = runs.get(runId);
      if (run?.retired) return;
      if (fact.kind === 'session-started') {
        admitVerifiedSession(runId, fact.providerSessionId); return;
      }
      const session = run?.sessions.get(fact.providerSessionId);
      if (!session || session.ended) return;
      if (fact.kind === 'session-ended') { disconnect(runId, session); return; }
      if (session.saturated) return;
      // A desktop turn can start sampling without a delivered submit. Only
      // a fresh root request can open that turn, never a late end or retry
      // from a previous turn. Process its first attempt below as usual.
      const sampling = fact.kind === 'model-request' && fact.phase === 'started' && !session.turns.has(fact.turnId);
      if (fact.kind === 'turn-submitted' || fact.kind === 'compact-requested' || sampling) {
        if (session.turns.has(fact.turnId)) return;
        if (session.turns.size >= MAX_TURNS) { session.saturated = true; endActivity(session); emit(runId, session); return; }
        session.requests.clear(); delete session.approval; delete session.activeRequest; delete session.attempt; delete session.outcome;
        clear(session); session.turns.add(fact.turnId); session.turn = fact.turnId;
        if (!session.replyTurn) session.work = randomUUID();
        session.interrupted = false;
        if (!sampling) { emit(runId, session); return; }
      }
      if (!fact.turnId || fact.turnId !== session.turn || session.interrupted) return;
      if (fact.kind === 'approval-check') {
        // Emitted before a decision. A rule may handle it without showing a dialog.
        if (session.approval) return;
        resumeAfterReply(session); endActivity(session);
        delete session.attempt; delete session.outcome;
        session.approval = true; emit(runId, session); return;
      }
      if (fact.kind === 'model-request') {
        const { requestId, attempt, phase } = fact;
        const seen = session.requests.get(requestId);
        if (seen === undefined && session.requests.size >= 1024) {
          session.saturated = true; endActivity(session); emit(runId, session); return;
        }
        // A late end cannot stop a later attempt. Remember even an end received
        // without its start, so a delayed start cannot resurrect it.
        if (seen !== undefined && (attempt < seen || (phase === 'started' && attempt === seen))) return;
        session.requests.set(requestId, attempt);
        if (phase === 'started') {
          resumeAfterReply(session);
          delete session.approval; session.activeRequest = requestId; delete session.outcome;
        } else {
          if (session.activeRequest !== requestId) return;
          delete session.activeRequest; session.outcome = phase;
        }
        session.attempt = attempt;
        clear(session); emit(runId, session); return;
      }
      if (fact.kind === 'turn-interrupted') {
        delete session.activeRequest; delete session.attempt; session.outcome = 'interrupted';
        if (session.replyTurn === fact.turnId) resumeAfterReply(session);
        delete session.approval; session.interrupted = true; session.capabilities.cancelled = 'supported';
        feedback(runId, session, { activities: [], waitingForInput: false,
          occurrence: { id: randomUUID(), kind: 'cancelled' } }); return;
      }
      if (fact.kind === 'tool-returned') {
        if (session.tools.has(fact.toolCallId)) return;
        if (session.tools.size >= 1024) { session.saturated = true; endActivity(session); emit(runId, session); return; }
        session.tools.add(fact.toolCallId);
        const resumed = resumeAfterReply(session) || session.approval;
        delete session.approval;
        if (fact.activity === 'other') { if (resumed) emit(runId, session); return; }
        session.capabilities[fact.activity] = 'supported';
        feedback(runId, session, { activities: [], waitingForInput: false,
          recentActivity: { id: randomUUID(), kind: fact.activity } });
      } else if (fact.kind === 'compact-finished') {
        // PostCompact has no occurrence ID. Coalesce all completions in this turn.
        if (session.compactedTurn === fact.turnId) return;
        session.compactedTurn = fact.turnId; session.capabilities.compacting = 'supported';
        feedback(runId, session, { activities: [], waitingForInput: false,
          recentActivity: { id: randomUUID(), kind: 'compacting' } });
      } else if (fact.kind === 'stop-requested') {
        endActivity(session);
        // A later turn can stop without a text reply, even if its sampling
        // hooks were unavailable. Retire the prior reply without inventing one.
        if (session.replyTurn !== fact.turnId) {
          resumeAfterReply(session);
          if (fact.hasReply) session.replyTurn = fact.turnId;
        }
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
      for (const session of run.sessions.values()) if (session.connected) disconnect(runId, session);
      // Keep bounded tombstones; never re-admit an old run with replayed startup.
    },
    stop(): void {
      if (closed) return; closed = true;
      for (const [runId, run] of runs) {
        run.retired = true;
        for (const session of run.sessions.values()) if (session.connected) disconnect(runId, session);
      }
      runs.clear();
    },
  };
}
