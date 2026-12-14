import { projectPetPresentation, petActionCatalog } from '@agent-pet/pet-runtime';
import { standardBehavior, type SessionState } from '@agent-pet/domain';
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

/** Count sustained behaviors only. Connection presence and unread results are separate signals. */
export function activeSessionLabel(records: SessionState['sessions']): string {
  let working = 0, waiting = 0, latestWork = 0, latestWait = 0;
  for (const record of Object.values(records)) {
    if (!record.behaviorOrder) continue;
    const behavior = standardBehavior(record);
    if (behavior === 'working') {
      working++;
      latestWork = Math.max(latestWork, record.behaviorOrder);
    } else if (behavior === 'waiting_input') {
      waiting++;
      latestWait = Math.max(latestWait, record.behaviorOrder);
    }
  }
  if (working + waiting === 1) return working ? '工作中' : '等你处理';
  const parts = [working && `工作中 ${working}`, waiting && `等你处理 ${waiting}`].filter(Boolean);
  if (latestWait > latestWork) parts.reverse();
  return parts.join(' · ');
}

export function projectHomePets(configurations: ConfigurationsState, sessions: SessionState, defaultName: string): HomePet[] {
  return configurations.records.filter(record => configurationOnline(record) && record.pet).map(record => {
    if (record.provider === 'claude' && record.claude?.scope !== 'task-events') return { connectionCue: record.connectionCue, id: record.id, assetId: record.pet?.assetId ?? 'starter', agent: providerLabels.claude, name: record.pet?.name ?? defaultName, configuration: record.name, action: 'presence', restAction: 'presence', status: '陪伴中 · 任务状态暂不可用' };
    const bubbles = sessions.bubbles.filter(bubble => configurations.sessionConfigurations[bubble.sessionId] === record.id);
    const records = configurationSessions(configurations, sessions, record.id);
    const presentation = projectPetPresentation({ sessions: records, bubbles });
    const action = presentation.action;
    const label = presentation.replay && presentation.restAction !== 'idle' ? presentation.restAction : action;
    const status = label === 'working' || label === 'waiting_input' ? activeSessionLabel(records)
      : label === 'idle' ? '陪伴中' : label === 'error' ? record.provider === 'claude' ? '回答出错了' : '出错了' : label === 'success' ? '已完成' : petActionCatalog[label].label;
    return { connectionCue: record.connectionCue, id: record.id, assetId: record.pet?.assetId ?? 'starter', agent: providerLabels[record.provider], name: record.pet?.name ?? defaultName, configuration: record.name, action, status, replay: presentation.replay, restAction: presentation.restAction };
  });
}
