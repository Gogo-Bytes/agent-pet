import { antigravityTerminationReasons, type AntigravityHookFact } from './normalize.js';

const reasonSet = new Set<string>(antigravityTerminationReasons);

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function validAntigravityHookFact(value: unknown): value is AntigravityHookFact {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v).sort().join(',');
  if (!validId(v.providerSessionId)) return false;
  if (v.kind === 'session-started') return keys === 'kind,providerSessionId';
  if (v.kind === 'invocation-started') {
    return keys === 'invocationNum,kind,providerSessionId' &&
      typeof v.invocationNum === 'number' && Number.isInteger(v.invocationNum) && v.invocationNum >= 0 && v.invocationNum <= 10_000;
  }
  if (v.kind === 'turn-stopped') {
    return keys === 'continuationActive,fullyIdle,kind,providerSessionId,terminationReason' &&
      typeof v.terminationReason === 'string' && reasonSet.has(v.terminationReason) &&
      typeof v.fullyIdle === 'boolean' && typeof v.continuationActive === 'boolean';
  }
  return false;
}
