import { standardBehavior, type SessionBubble, type SessionRecord, type SessionState } from '@agent-pet/domain';
import { configurationOnline, type ConfigurationsState } from '../../shared/configurations.js';

export const taskKinds = ['waiting_input', 'approval_requested', 'error-unread', 'reply-unread', 'completed-unread', 'working'] as const;
export type TaskKind = typeof taskKinds[number];

export function sessionActivity(session: SessionRecord) {
  if (session.connected && session.status === 'approval_requested') return 'approval_requested';
  if (!session.behaviorOrder) return;
  const behavior = standardBehavior(session);
  if (behavior === 'working' || behavior === 'waiting_input') return behavior;
}

// Activity requires a live connection. Results remain actionable after the CLI exits.
export function projectConnectionTasks(state: ConfigurationsState | null, sessions: SessionState) {
  const records = state?.records ?? [];
  const groups = new Map<string, { sessions: Record<string, SessionRecord>; unread: SessionBubble[] }>();
  for (const record of records) groups.set(record.id, { sessions: {}, unread: [] });
  const totals: Record<TaskKind, { count: number; connections: string[] }> = {
    approval_requested: { count: 0, connections: [] },
    waiting_input: { count: 0, connections: [] },
    'error-unread': { count: 0, connections: [] },
    'reply-unread': { count: 0, connections: [] },
    'completed-unread': { count: 0, connections: [] },
    working: { count: 0, connections: [] },
  };
  function owner(sessionId: string) {
    const id = state?.sessionConfigurations[sessionId];
    return id ? groups.get(id) : undefined;
  }
  for (const [key, session] of Object.entries(sessions.sessions)) {
    const group = owner(key);
    if (group) group.sessions[key] = session;
  }
  for (const bubble of [...sessions.bubbles].reverse()) {
    if (bubble.unread) owner(bubble.sessionId)?.unread.push(bubble);
  }
  for (const record of records) {
    const group = groups.get(record.id)!;
    function count(kind: TaskKind) {
      const total = totals[kind];
      total.count++;
      if (total.connections.at(-1) !== record.id) total.connections.push(record.id);
    }
    if (configurationOnline(record)) {
      for (const session of Object.values(group.sessions)) {
        const activity = sessionActivity(session);
        if (activity) count(activity);
      }
    }
    for (const { status } of group.unread) {
      if (status === 'reply-unread' || status === 'completed-unread' || status === 'error-unread') count(status);
    }
  }
  return { groups, totals, unreadCount: totals['error-unread'].count + totals['reply-unread'].count + totals['completed-unread'].count };
}
export type ConnectionTasks = ReturnType<typeof projectConnectionTasks>;
