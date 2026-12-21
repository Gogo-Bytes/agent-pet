import { projectPetPresentation, petActionCatalog } from '@agent-pet/pet-runtime';
import { sessionActivity } from './connection-tasks.js';
import type { SessionState } from '@agent-pet/domain';
import { configurationOnline, type AgentConfiguration, type ConfigurationsState } from '../../shared/configurations.js';
import type { HomePet } from './CompanionScene.js';
export function petLabel(assetId: string, name: string): string {
  return assetId === 'starter' ? name : assetId;
}
export const providerLabels = { pi: 'pi', codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity CLI', opencode: 'OpenCode', gemini: 'Gemini CLI', cursor: 'Cursor' };
export function providerSubtitle({ name, provider }: Pick<AgentConfiguration, 'name' | 'provider'>): string | null {
  const label = providerLabels[provider], normalized = name.trim().replace(/\s+/g, ' ').toLowerCase();
  return normalized === label.toLowerCase() || (provider === 'codex' && normalized === 'codex cli') ? null : label;
}
export function configurationSessions(configurations: ConfigurationsState, sessions: SessionState, id: string) {
  return Object.fromEntries(Object.entries(sessions.sessions).filter(([key]) => configurations.sessionConfigurations[key] === id));
}

// Reserve real names first, including names that already end in a number.
function distinctLabels(records: { id: string; name: string }[], labels = new Map<string, string>()) {
  const names = new Set(records.map(record => record.name));
  const used = new Set(labels.values());
  for (const { id, name } of records) {
    if (labels.has(id)) continue;
    let label = name;
    if (used.has(name)) {
      let i = 2;
      do { label = `${name} · ${i++}`; } while (names.has(label) || used.has(label));
    }
    used.add(label);
    labels.set(id, label);
  }
  return labels;
}

// Use the full list so a sibling going offline never changes another connection’s label.
export function connectionLabels(records: AgentConfiguration[]) {
  return distinctLabels(records);
}

export const requestLabels = {
  completed: '模型请求已返回', failed: '模型请求失败', cancelled: '模型请求已取消',
  interrupted: '本轮已中断', unconfirmed: '请求结果未确认',
};

export function requestStatus(record: SessionState['sessions'][string]) {
  const label = record.requestOutcome ? requestLabels[record.requestOutcome] : '工作中';
  return record.requestAttempt && record.requestAttempt > 1 ? `${label} · 第 ${record.requestAttempt} 次尝试` : label;
}

export function lastSession(records: SessionState['sessions']) {
  return Object.values(records).reduce<SessionState['sessions'][string] | undefined>(
    (last, session) => !last || session.observedAt >= last.observedAt ? session : last, undefined);
}

export function onlineSessions(records: SessionState['sessions'], bubbles: SessionState['bubbles']) {
  const live = Object.values(records).filter(record => record.connected !== false && record.status !== 'offline');
  const names = live.map(record => ({ id: record.sessionId, name: record.agentName?.trim() || record.projectName?.trim() || '会话' }));
  // Keep existing bubble labels reserved for this connection, including unread results.
  const labels = distinctLabels(names, new Map(bubbles.filter(bubble => {
    const session = records[bubble.sessionId];
    return session?.agentName || session?.projectName;
  }).map(bubble => [bubble.sessionId, bubble.name])));
  return live.map(record => {
    const behavior = sessionActivity(record);
    const status = record.submitted ? '已提交' : behavior === 'approval_requested' ? '已请求确认' : behavior === 'waiting_input' ? '等你处理' :
      behavior === 'working' || record.requestOutcome ? requestStatus(record) : '在线';
    return { id: record.sessionId, name: labels.get(record.sessionId)!, status, behavior };
  });
}

/** Count live activity only. Connection presence and unread results are separate signals. */
export function activeSessionLabel(records: SessionState['sessions']): string {
  let submitted = 0, requested = 0, working = 0, waiting = 0, latestWork = 0, latestWait = 0;
  for (const record of Object.values(records)) {
    const behavior = sessionActivity(record);
    if (record.connected && record.submitted) submitted++;
    if (behavior === 'approval_requested') requested++;
    if (!record.behaviorOrder) continue;
    if (behavior === 'working') {
      working++;
      latestWork = Math.max(latestWork, record.behaviorOrder);
    } else if (behavior === 'waiting_input') {
      waiting++;
      latestWait = Math.max(latestWait, record.behaviorOrder);
    }
  }
  if (submitted + requested + working + waiting === 1) return submitted ? '已提交' : requested ? '已请求确认' : working ? '工作中' : '等你处理';
  const parts = [working && `工作中 ${working}`, waiting && `等你处理 ${waiting}`].filter(Boolean);
  if (latestWait > latestWork) parts.reverse();
  if (requested) parts.push(`已请求确认 ${requested}`);
  if (submitted) parts.push(`已提交 ${submitted}`);
  return parts.join(' · ');
}

export function projectHomePets(configurations: ConfigurationsState, sessions: SessionState, defaultName: string): HomePet[] {
  const labels = connectionLabels(configurations.records);
  return configurations.records.filter(record => configurationOnline(record) && record.pet).map(record => {
    if (record.provider === 'claude' && record.claude?.scope !== 'task-events') return { connectionCue: record.connectionCue, id: record.id, assetId: record.pet?.assetId ?? 'starter', agent: providerLabels.claude, name: record.pet?.name ?? defaultName, configuration: labels.get(record.id)!, action: 'presence', restAction: 'presence', status: '陪伴中 · 任务状态暂不可用' };
    const bubbles = sessions.bubbles.filter(bubble => configurations.sessionConfigurations[bubble.sessionId] === record.id);
    const records = configurationSessions(configurations, sessions, record.id);
    const presentation = projectPetPresentation({ sessions: records, bubbles });
    const action = presentation.action;
    const label = presentation.replay && presentation.restAction !== 'idle' ? presentation.restAction : action;
    const status = label === 'working' || label === 'waiting_input' ? activeSessionLabel(records)
      : label === 'idle' ? activeSessionLabel(records) || '陪伴中' : label === 'error' ? record.provider === 'claude' ? '回答出错了' : '出错了' : label === 'success' ? '已完成' : petActionCatalog[label].label;
    return { connectionCue: record.connectionCue, id: record.id, assetId: record.pet?.assetId ?? 'starter', agent: providerLabels[record.provider], name: record.pet?.name ?? defaultName, configuration: labels.get(record.id)!, action, status, replay: presentation.replay, restAction: presentation.restAction };
  });
}
