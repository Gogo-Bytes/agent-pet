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

/**
 * Pure boundary normalization for Antigravity hooks.json stdin payloads.
 * Discards lastUserInput, toolCall, transcriptPath, artifactDirectoryPath,
 * workspacePaths, cwd, modelName and raw error text.
 */
export function normalizeAntigravityHook(raw: string): AntigravityHookNormalization {
  if (Buffer.byteLength(raw, 'utf8') > MAX_ANTIGRAVITY_HOOK_BYTES) return { status: 'rejected' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: 'rejected' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 'rejected' };
  const record = parsed as Record<string, unknown>;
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
  const rawReason = typeof record.terminationReason === 'string' ? record.terminationReason : 'UNKNOWN';
  const terminationReason: AntigravityTerminationReason = terminationReasonSet.has(rawReason)
    ? (rawReason as AntigravityTerminationReason)
    : 'UNKNOWN';
  const fullyIdle = typeof record.fullyIdle === 'boolean' ? record.fullyIdle : true;
  const continuationActive = typeof record.continuationActive === 'boolean' ? record.continuationActive : false;
  return {
    status: 'accepted',
    fact: { kind: 'turn-stopped', providerSessionId, terminationReason, fullyIdle, continuationActive },
  };
}
