import type { CompanionFacts, ObservationCapabilities } from './companion.js';
export * from './companion.js';
export type Provider = 'codex' | 'pi' | 'claude' | 'antigravity';

export type SessionStatus =
  | 'working'
  | 'completed'
  | 'replied'
  | 'error'
  | 'idle'
  | 'approval_requested'
  | 'waiting_input'
  | 'unknown'
  | 'offline';

export type DisplayStatus = 'submitted' | 'approval_requested' | 'waiting_input' | 'working' | 'reply-unread' | 'completed-unread' | 'error-unread';
export type TaskFailure = 'authentication' | 'access' | 'billing' | 'rate-limit' | 'service' | 'request' | 'model';

export type SessionObservation = {
  sessionId: string;
  provider: Provider;
  configurationId?: string;
  status: SessionStatus;
  /** Transient submission notice. A previous result may still be unread. */
  submitted?: true;
  /** Last model request or explicit turn interrupt. Never inferred success. */
  requestOutcome?: 'completed' | 'failed' | 'cancelled' | 'interrupted' | 'unconfirmed';
  /** One-based provider attempt within a model request, including fallback. */
  requestAttempt?: number;
  failure?: TaskFailure;
  agentName?: string;
  projectName?: string;
  observedAt: string;
  providerSessionId?: string;
  processInstanceId?: string;
  workId?: string;
  revision?: number;
  connected?: boolean;
  baseline?: boolean;
  capabilities?: ObservationCapabilities;
  facts?: CompanionFacts;
};

export type SessionRecord = SessionObservation & {
  name: string;
  behaviorOrder?: number;
};

export function standardBehavior(observation: SessionObservation) {
  if (observation.connected === false || observation.status === 'offline') return 'idle';
  if (observation.facts?.waitingForInput && observation.capabilities?.waiting_input === 'supported') return 'waiting_input';
  if (observation.status === 'completed' || observation.status === 'error') return observation.status;
  return observation.status === 'working' ? 'working' : 'idle';
}

type SessionMeta = {
  lastRevision?: number;
  lastObservedAt?: string;
  acknowledgedTerminal?: string;
  suspended?: { behavior: 'working' | 'waiting_input'; order: number; workId: string | undefined };
};

export type SessionBubble = {
  notificationId: number;
  sessionId: string;
  name: string;
  status: DisplayStatus;
  failure?: TaskFailure;
  unread: boolean;
};

export type SessionState = {
  behaviorSequence?: number;
  notificationSequence?: number;
  sessions: Readonly<Record<string, SessionRecord>>;
  bubbles: readonly SessionBubble[];
  sessionMeta?: Readonly<Record<string, SessionMeta>>;
};

const MAX_RETAINED_SESSIONS = 256;

export function createSessionState(): SessionState {
  return { sessions: {}, bubbles: [], sessionMeta: {} };
}

export function applyObservation(
  state: SessionState,
  observation: SessionObservation,
): SessionState {
  const previousMeta = state.sessionMeta?.[observation.sessionId];
  if (isStale(previousMeta, observation)) return state;

  // A reconnect baseline cannot invent history or erase an unread result already
  // held by this Application. A fresh process with no result stays idle.
  const previous = state.sessions[observation.sessionId];
  const disconnected = observation.connected === false || observation.status === 'offline';
  const existing = state.bubbles.find(bubble => bubble.sessionId === observation.sessionId);
  const unread = existing?.unread ? existing : undefined;
  if ((disconnected || (observation.baseline && observation.status === 'idle') ||
      (observation.status === 'unknown' && observation.workId === previous?.workId)) && previous &&
      unread) {
    const { workId: _current, ...update } = observation;
    observation = { ...update, status: previous.status, ...(previous.workId ? { workId: previous.workId } : {}),
      ...(disconnected ? { connected: false } : {}) };
  }
  const name = disconnected && previous ? previous.name : getSessionName(observation);
  const behavior = standardBehavior(observation);
  const previousBehavior = previous && standardBehavior(previous);
  const terminal = behavior === 'completed' || behavior === 'error';
  // Closing a prompt can expose an old unread result; that is not a new completion.
  const retainedResult = terminal && previous?.status === behavior && previous.workId === observation.workId;
  // Reconnecting peers can arrive in either order. A matching baseline restores
  // the old turn's priority without overtaking a later action in another session.
  const suspended = previousMeta?.suspended;
  const restoredOrder = observation.baseline && suspended && suspended.behavior === behavior &&
    suspended.workId === observation.workId ? suspended.order : undefined;
  const changed = behavior !== 'idle' && !restoredOrder && !retainedResult && !(terminal && isAcknowledgedTerminal(previousMeta, observation)) &&
    (previousBehavior !== behavior || previous?.workId !== observation.workId);
  const behaviorSequence = (state.behaviorSequence ?? 0) + Number(changed);
  const sessions = { ...state.sessions };
  if (changed) {
    // Superseded results stay unread, but only sustained behaviors may resume.
    for (const record of Object.values(sessions)) {
      const displayed = standardBehavior(record);
      if (record.configurationId === observation.configurationId && record.behaviorOrder &&
          (displayed === 'completed' || displayed === 'error')) {
        sessions[record.sessionId] = { ...record, behaviorOrder: 0 };
      }
    }
  }
  const behaviorOrder = restoredOrder ?? (changed ? behaviorSequence : behavior === previousBehavior ? previous?.behaviorOrder ?? 0 : 0);
  sessions[observation.sessionId] = { ...observation, name, behaviorOrder };
  const noticeOnly = observation.submitted && !disconnected && !unread;
  const displayStatus = disconnected ? unread?.status : noticeOnly ? 'submitted' : toDisplayStatus(observation.status);
  const metadata = nextMeta(previousMeta, observation);
  if (disconnected) {
    if (previous?.behaviorOrder && (previousBehavior === 'working' || previousBehavior === 'waiting_input')) {
      metadata.suspended = { behavior: previousBehavior, order: previous.behaviorOrder, workId: previous.workId };
    } else if (suspended) metadata.suspended = suspended;
  }
  const meta = {
    ...state.sessionMeta,
    [observation.sessionId]: metadata,
  };
  let notificationSequence = state.notificationSequence ?? 0;
  let bubbles = state.bubbles;
  if (!displayStatus || (!noticeOnly && isAcknowledgedTerminal(previousMeta, observation))) {
    if (existing) bubbles = bubbles.filter(bubble => bubble !== existing);
  } else {
    // Metadata, disconnects and duplicate results keep the same place in the stack.
    const same = existing?.status === displayStatus && previous?.workId === observation.workId;
    const label = existing && previous?.name === name ? existing.name : bubbleName(name, observation, state);
    if (!same) {
      bubbles = [...bubbles.filter(bubble => bubble !== existing), {
        notificationId: ++notificationSequence, sessionId: observation.sessionId,
        name: label, status: displayStatus, unread: displayStatus.endsWith('-unread'),
        ...(displayStatus === 'error-unread' && observation.failure && { failure: observation.failure }),
      }];
    } else if (existing.name !== label) {
      bubbles = bubbles.map(bubble => bubble === existing ? { ...bubble, name: label } : bubble);
    }
  }
  const retained = retainSessions(sessions, meta, bubbles);
  return { behaviorSequence, notificationSequence, sessions: retained.sessions, bubbles, sessionMeta: retained.meta };
}

function bubbleName(name: string, observation: SessionObservation, state: SessionState): string {
  const taken = new Set(state.bubbles.filter(bubble => bubble.sessionId !== observation.sessionId &&
    state.sessions[bubble.sessionId]?.configurationId === observation.configurationId).map(bubble => bubble.name));
  let label = name;
  for (let n = 2; taken.has(label); n++) label = `${name} · ${n}`;
  return label;
}

export function acknowledgeBubble(
  state: SessionState,
  sessionId: string,
): SessionState {
  const bubble = state.bubbles.find((candidate) => candidate.sessionId === sessionId);
  const session = state.sessions[sessionId];
  const sessionMeta = state.sessionMeta ?? {};
  const acknowledgedTerminal = bubble?.unread && session
    ? terminalKey(session)
    : sessionMeta[sessionId]?.acknowledgedTerminal;

  const bubbles = state.bubbles.filter(
    (candidate) => candidate.sessionId !== sessionId || !candidate.unread,
  );
  const sessions = { ...state.sessions };
  if (bubble?.unread && session && standardBehavior(session) !== 'waiting_input') {
    if (session.connected === false) delete sessions[sessionId];
    else if (session.status === 'completed' || session.status === 'error') {
      // Acknowledging a result ends its presentation, not the live session.
      sessions[sessionId] = { ...session, status: 'idle', behaviorOrder: 0 };
    }
  }
  const meta = {
    ...sessionMeta,
    [sessionId]: {
      ...sessionMeta[sessionId],
      ...(acknowledgedTerminal ? { acknowledgedTerminal } : {}),
    },
  };
  const retained = retainSessions(sessions, meta, bubbles);
  return { ...state, sessions: retained.sessions, sessionMeta: retained.meta, bubbles };
}

function retainSessions(
  sessions: Record<string, SessionRecord>,
  meta: Record<string, SessionMeta>,
  bubbles: readonly SessionBubble[],
): { sessions: Record<string, SessionRecord>; meta: Record<string, SessionMeta> } {
  const ids = Object.keys(sessions);
  const protectedIds = new Set(bubbles.map(bubble => bubble.sessionId));
  const removable = ids.filter(id => !protectedIds.has(id) && standardBehavior(sessions[id]!) === 'idle');
  const removeCount = Math.min(removable.length, Math.max(0, ids.length - MAX_RETAINED_SESSIONS));
  const removed = new Set(removable.slice(0, removeCount));
  const metaIds = Object.keys(meta);
  const removableMeta = metaIds.filter(id => !sessions[id] && !!meta[id]?.acknowledgedTerminal);
  const metaRemoveCount = Math.min(removableMeta.length, Math.max(0, metaIds.length - MAX_RETAINED_SESSIONS));
  removableMeta.slice(0, metaRemoveCount).forEach(id => removed.add(id));
  if (!removed.size) return { sessions, meta };
  const nextSessions = Object.fromEntries(Object.entries(sessions).filter(([id]) => !removed.has(id)));
  const nextMeta = Object.fromEntries(Object.entries(meta).filter(([id]) => !removed.has(id)));
  return { sessions: nextSessions, meta: nextMeta };
}

function getSessionName(observation: SessionObservation): string {
  return (
    observation.agentName?.trim() ||
    observation.projectName?.trim() ||
    `${observation.provider} ${observation.sessionId}`
  );
}

function toDisplayStatus(status: SessionStatus): DisplayStatus | undefined {
  switch (status) {
    case 'approval_requested':
    case 'waiting_input':
    case 'working':
      return status;
    case 'replied':
      return 'reply-unread';
    case 'completed':
      return 'completed-unread';
    case 'error':
      return 'error-unread';
    default:
      return undefined;
  }
}

function terminalKey(observation: SessionObservation): string {
  return `${observation.workId ?? 'default'}:${observation.status}`;
}

function isAcknowledgedTerminal(
  previousMeta: SessionMeta | undefined,
  observation: SessionObservation,
): boolean {
  return (
    observation.status === 'completed' || observation.status === 'error' || observation.status === 'replied'
  ) && previousMeta?.acknowledgedTerminal === terminalKey(observation);
}

function isStale(
  previousMeta: SessionMeta | undefined,
  observation: SessionObservation,
): boolean {
  if (!previousMeta || (observation.baseline && observation.connected !== false)) return false;
  if (
    observation.revision !== undefined &&
    previousMeta.lastRevision !== undefined
  ) {
    return observation.revision <= previousMeta.lastRevision;
  }
  return Boolean(
    previousMeta.lastObservedAt &&
    observation.observedAt < previousMeta.lastObservedAt,
  );
}

function nextMeta(
  previousMeta: SessionMeta | undefined,
  observation: SessionObservation,
): SessionMeta {
  const acknowledgedTerminal = observation.status === 'working'
    ? undefined
    : previousMeta?.acknowledgedTerminal;
  return {
    ...(observation.revision !== undefined
      ? { lastRevision: observation.revision }
      : {}),
    lastObservedAt: observation.observedAt,
    ...(acknowledgedTerminal ? { acknowledgedTerminal } : {}),
  };
}
