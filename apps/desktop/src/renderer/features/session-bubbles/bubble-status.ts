import type { DisplayStatus } from '@agent-pet/domain';
import type { IconName } from '../../management/components/icons.js';

export const bubbleStatus: Record<DisplayStatus, { label: string; icon: IconName }> = {
  working: { label: '正在工作', icon: 'clock' },
  'reply-unread': { label: '有新回复', icon: 'bell' },
  'completed-unread': { label: '已完成', icon: 'check' },
  'error-unread': { label: '发生错误', icon: 'alert' },
};
