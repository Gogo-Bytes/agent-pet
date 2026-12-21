import { randomUUID } from 'node:crypto';
import type { SessionObservation, TaskFailure } from '../../packages/domain/src/index.js';
import type { ClaudeFailureKind, ClaudeHookFact } from './normalize.js';

// Only the correlated StopFailure category can refine an error. Never forward error text.
const failureReasons: Partial<Record<ClaudeFailureKind, TaskFailure>> = {
  authentication_failed: 'authentication', cloud_credential_error: 'authentication',
  oauth_org_not_allowed: 'access', account_on_hold: 'access', billing_error: 'billing',
  rate_limit: 'rate-limit', overloaded: 'service', server_error: 'service',
  invalid_request: 'request', model_not_found: 'model',
};

const SUBMISSION_NOTICE_MS = 8_000;

type Session = {
  submissionTimer?: ReturnType<typeof setTimeout>;
  nativeId: string; id: string; revision: number; connected: boolean;
  prompt?: string; observedPrompt?: string; replied?: boolean; work?: string; failure?: ClaudeFailureKind; ended: boolean; saturated: boolean;
  activity?: { status: 'working' } | { status: 'approval_requested' | 'waiting_input'; pending: number };
  interrupted?: boolean;
  prompts: Set<string>; tools: Set<string>;
};
// Submission alone cannot displace a previous unread result.
function confirmWork(session: Session, promptId: string): boolean {
  if (session.observedPrompt === promptId && !session.replied) return false;
  session.observedPrompt = promptId; session.work = randomUUID(); delete session.failure; delete session.replied;
  return true;
}
type Run = { sessions: Map<string, Session>; current: Session };

/** Main-private correlation. Native identities never become Application/Renderer IDs.
 * Pre-hooks and Stop are deliberately not execution/completion signals: other hooks
 * can still block or continue them. Tool results can confirm a new prompt ran.
 */
export function createClaudeObservations(options: {
  publish(observation: SessionObservation): void;
  name(): string;
  now?: () => Date;
}) {
  const runs = new Map<string, Run>();
  let closed = false;
  const emit = (runId: string, session: Session, submitted = false) => {
    // Every subsequent state replaces the notice. Expiry only removes it,
    // without confirming work or changing the previous result's identity.
    clearTimeout(session.submissionTimer);
    delete session.submissionTimer;
    if (submitted) session.submissionTimer = setTimeout(() => emit(runId, session), SUBMISSION_NOTICE_MS);
    try {
      const failure = session.failure && failureReasons[session.failure];
      const waitingForInput = session.activity?.status === 'waiting_input';
      const observation: SessionObservation = { sessionId: session.id, provider: 'claude', processInstanceId: runId,
        providerSessionId: session.id, connected: session.connected,
        status: session.activity?.status ?? (session.failure ? 'error' : session.replied ? 'replied' : 'unknown'),
        ...(submitted && { submitted: true }),
        ...(session.interrupted && { requestOutcome: 'interrupted' }),
        ...(failure && { failure }),
        agentName: options.name(), observedAt: (options.now?.() ?? new Date()).toISOString(), revision: ++session.revision,
        ...(session.work ? { workId: session.work } : {}), capabilities: waitingForInput ? { waiting_input: 'supported' } : {},
        facts: { activities: [], waitingForInput } };
      const result: unknown = options.publish(observation); void Promise.resolve(result).catch(() => {});
    } catch { /* Consumer failure must not interrupt session cleanup or affect the Agent. */ }
  };
  const retireSession = (runId: string, session: Session) => {
    delete session.activity; session.connected = false; emit(runId, session);
  };
  return {
    accept({ runId, fact, activity }: { runId: string; fact: ClaudeHookFact; activity: boolean }): void {
      if (closed || fact.childId) return;
      let run = runs.get(runId);
      if (fact.kind === 'session-started') {
        if (run?.sessions.has(fact.providerSessionId)) return;
        if (!run && runs.size >= 32) return;
        if (run && run.sessions.size >= 32) return;
        if (run) {
          const previous = run.current;
          if (previous.connected) retireSession(runId, previous);
          if (closed || runs.get(runId) !== run || run.current !== previous) return;
        }
        const session: Session = { nativeId: fact.providerSessionId, id: randomUUID(), revision: 0,
          connected: true, ended: false, saturated: false, prompts: new Set(), tools: new Set() };
        if (run) { run.sessions.set(session.nativeId, session); run.current = session; }
        else { run = { sessions: new Map([[session.nativeId, session]]), current: session }; runs.set(runId, run); }
        emit(runId, session); return;
      }
      const session = run?.current;
      if (!run || !session || session.nativeId !== fact.providerSessionId || session.ended) return;
      if (fact.kind === 'session-ended') {
        delete session.activity; session.ended = true; emit(runId, session); return;
      }
      if (session.saturated) return;
      if (fact.kind === 'turn-submitted') {
        if (!fact.promptId || session.prompts.has(fact.promptId)) return;
        if (session.prompts.size >= 256) { session.saturated = true; delete session.activity; emit(runId, session); return; }
        session.prompts.add(fact.promptId); session.prompt = fact.promptId;
        if (activity || session.interrupted || session.activity || session.submissionTimer) {
          delete session.interrupted; delete session.activity;
          emit(runId, session, activity);
        }
        return;
      }
      // Missing prompt IDs on older Claude versions remain presence-only. Never attach
      // an uncorrelated result to whichever user prompt happened to arrive most recently.
      if (!fact.promptId || fact.promptId !== session.prompt || session.interrupted) return;
      if (session.observedPrompt === fact.promptId && session.failure) return;
      if (fact.kind === 'approval-check') {
        // PermissionRequest has no tool ID. Count overlapping checks under one
        // indicator. Repeated permission notifications never add another check.
        if (session.activity && session.activity.status !== 'working') {
          session.activity.pending++;
          return;
        }
        confirmWork(session, fact.promptId);
        session.activity = { status: 'approval_requested', pending: 1 }; emit(runId, session);
      } else if (fact.kind === 'permission-prompt') {
        // A notification can be delayed. Require a still-open request and
        // a deployed Interrupt hook to clear it when the user presses Esc.
        if (!activity || session.activity?.status !== 'approval_requested') return;
        session.activity.status = 'waiting_input'; emit(runId, session);
      } else if (fact.kind === 'turn-interrupted') {
        if (!activity) return;
        confirmWork(session, fact.promptId);
        delete session.activity; session.interrupted = true; emit(runId, session);
      } else if (fact.kind === 'response-streaming' || fact.kind === 'batch-finished') {
        if (!activity || session.activity?.status === 'working') return;
        confirmWork(session, fact.promptId);
        session.activity = { status: 'working' }; emit(runId, session);
      } else if (fact.kind === 'tool-succeeded' || fact.kind === 'tool-failed') {
        if (session.tools.has(fact.toolCallId)) return;
        if (session.tools.size >= 1024) { session.saturated = true; delete session.activity; emit(runId, session); return; }
        session.tools.add(fact.toolCallId);
        const fresh = confirmWork(session, fact.promptId);
        if (session.activity && session.activity.status !== 'working') {
          session.activity.pending--;
          if (session.activity.pending > 0) return;
          delete session.activity;
        } else if (!fresh) return;
        emit(runId, session);
      } else if (fact.kind === 'turn-failed') {
        confirmWork(session, fact.promptId);
        delete session.activity; session.failure = fact.failure; emit(runId, session);
      } else if (fact.kind === 'response-stopped') {
        if (session.observedPrompt === fact.promptId && session.replied) return;
        const fresh = confirmWork(session, fact.promptId);
        if (fact.hasReply) session.replied = true;
        if (fresh || session.replied || session.activity) { delete session.activity; emit(runId, session); }
      }
    },
    retire(runId: string): void {
      const run = runs.get(runId); if (!run) return;
      runs.delete(runId);
      for (const session of run.sessions.values()) if (session.connected) retireSession(runId, session);
    },
    stop(): void {
      if (closed) return; closed = true;
      for (const [runId, run] of runs) for (const session of run.sessions.values()) if (session.connected) retireSession(runId, session);
      runs.clear();
    },
  };
}
