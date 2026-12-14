import { readEventFields } from './fields.js';

export const MAX_ANTIGRAVITY_HOOK_BYTES = 64 * 1024;

export const antigravityTerminationReasons = [
  'NO_TOOL_CALL',
  'ERROR',
  'USER_CANCELED',
  'MAX_INVOCATIONS',
  'MAX_FORCED_INVOCATIONS',
  'MAX_TOKEN_BUDGET_EXCEEDED',
  'TERMINAL_STEP_TYPE',
  'TERMINAL_CUSTOM_HOOK',
  'INJECTED_RESPONSE',
  'UNKNOWN',
] as const;

export type AntigravityTerminationReason = typeof antigravityTerminationReasons[number];

export type AntigravityHookFact =
  | { kind: 'session-started'; providerSessionId: string }
  | { kind: 'invocation-started'; providerSessionId: string; invocationNum: number }
  | {
      kind: 'turn-stopped';
      providerSessionId: string;
      terminationReason: AntigravityTerminationReason;
      fullyIdle: boolean;
      continuationActive: boolean;
    };

export type AntigravityHookNormalization =
  | { status: 'accepted'; fact: AntigravityHookFact }
  | { status: 'ignored' }
  | { status: 'rejected' };

const terminationReasonSet = new Set<string>(antigravityTerminationReasons);

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function normalizeAntigravityHook(raw: Buffer): AntigravityHookNormalization {
  if (raw.length > MAX_ANTIGRAVITY_HOOK_BYTES) return { status: 'rejected' };
  let record: Record<string, unknown>;
  try {
    record = readEventFields(raw);
  } catch {
    return { status: 'rejected' };
  }
  const event = record.hookEventName;
  if (typeof event !== 'string' || !event) return { status: 'rejected' };
  if (event !== 'SessionStart' && event !== 'PreInvocation' && event !== 'Stop') {
    return { status: 'ignored' };
  }
  if (!validId(record.conversationId)) return { status: 'rejected' };
  const providerSessionId = record.conversationId;

  if (event === 'SessionStart') {
    return { status: 'accepted', fact: { kind: 'session-started', providerSessionId } };
  }
  if (event === 'PreInvocation') {
    const num = record.invocationNum;
    if (num !== undefined && (typeof num !== 'number' || !Number.isInteger(num) || num < 0 || num > 10_000)) {
      return { status: 'rejected' };
    }
    return { status: 'accepted', fact: { kind: 'invocation-started', providerSessionId, invocationNum: num ?? 0 } };
  }
  // Stop requires positive idle evidence. The optional continuation flag may be absent.
  const { fullyIdle, continuationActive = false } = record;
  if (typeof fullyIdle !== 'boolean' || typeof continuationActive !== 'boolean') return { status: 'rejected' };
  const rawReason = typeof record.terminationReason === 'string' ? record.terminationReason : 'UNKNOWN';
  const terminationReason: AntigravityTerminationReason = terminationReasonSet.has(rawReason)
    ? (rawReason as AntigravityTerminationReason)
    : 'UNKNOWN';
  return {
    status: 'accepted',
    fact: { kind: 'turn-stopped', providerSessionId, terminationReason, fullyIdle, continuationActive },
  };
}
