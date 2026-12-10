/**
 * Inert additive hook entry for Antigravity hooks.json.
 * Registers only SessionStart, PreInvocation and Stop under the dedicated
 * "agent-pet-observer" hook key. Never merges or edits existing user hooks here.
 */
export const ANTIGRAVITY_HOOK_KEY = 'agent-pet-observer';
export const antigravityHookEvents = ['SessionStart', 'PreInvocation', 'Stop'] as const;

function quote(value: string): string {
  if (!value.startsWith('/') || value.length > 4096 || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('An absolute executable, observer and activation path are required');
  }
  return `'${value.replaceAll("'", "'\"'\"'")}'`;
}

export function createAntigravityHookCommand(
  nodeExecutable: string,
  observerPath: string,
  activationPath: string,
  runAsNode = false,
): string {
  return `${runAsNode ? 'ELECTRON_RUN_AS_NODE=1 ' : ''}${quote(nodeExecutable)} ${quote(observerPath)} ${quote(activationPath)}`;
}

export function createAntigravityNormalHookDocument(
  nodeExecutable: string,
  observerPath: string,
  activationPath: string,
  runAsNode = false,
): string {
  const command = createAntigravityHookCommand(nodeExecutable, observerPath, activationPath, runAsNode);
  const entry = Object.fromEntries(
    antigravityHookEvents.map(event => [event, [{ type: 'command', command, timeout: 2 }]]),
  );
  return JSON.stringify({ [ANTIGRAVITY_HOOK_KEY]: entry }, null, 2);
}
