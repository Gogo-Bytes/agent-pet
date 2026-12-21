import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { readHookBytes } from '../hook-runtime/input.js';
import { privatePath, readPrivateActivation } from '../hook-runtime/private-activation.js';
import { validHookEndpoint } from '../hook-runtime/transport.js';
import { normalizeAntigravityHook, MAX_ANTIGRAVITY_HOOK_BYTES } from './normalize.js';

async function main(): Promise<void> {
  if (process.argv.length !== 3) return;
  const input = await readHookBytes(process.stdin, MAX_ANTIGRAVITY_HOOK_BYTES);
  if (input === undefined) return;
  const normalized = normalizeAntigravityHook(input);
  input.fill(0);
  if (normalized.status !== 'accepted') return;
  const value = readPrivateActivation(process.argv[2]);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).sort().join(',') !== 'configurationId,executable,observerExecutable,provider,schemaVersion,token,url' ||
      v.schemaVersion !== 1 || v.provider !== 'antigravity' || typeof v.configurationId !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v.configurationId) ||
      !privatePath(v.executable) || !privatePath(v.observerExecutable) ||
      typeof v.url !== 'string' || typeof v.token !== 'string' ||
      !validHookEndpoint(v.url, v.token, '/antigravity-native-presence') || new URL(v.url).href !== v.url) return;

  const body = JSON.stringify({ schemaVersion: 1, hookPid: process.pid, eventId: randomUUID(), fact: normalized.fact });
  await new Promise<void>(resolve => {
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); request.destroy(); resolve(); };
    const request = http.request(v.url as string, {
      method: 'POST',
      agent: false,
      headers: {
        Authorization: 'Bearer ' + v.token,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    }, response => { response.destroy(); finish(); });
    const timer = setTimeout(finish, 800);
    request.on('error', finish);
    request.on('close', finish);
    request.end(body);
  });
}

function exitCleanly(): never {
  try { process.stdout.write('{}\n'); } catch { /* Ignore broken stdout pipe. */ }
  process.exit(0);
}

// Antigravity expects valid protojson on stdout. Always emit {} and exit 0 so observation never blocks the agent.
void main().then(exitCleanly, exitCleanly);
