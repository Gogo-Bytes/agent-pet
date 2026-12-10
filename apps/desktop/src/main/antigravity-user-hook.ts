import * as fs from 'node:fs';
import { join } from 'node:path';
import type { AntigravityHookAddition } from '../shared/antigravity-connection.js';
import { samePersistedIdentity, withVolumeIdentity } from './durable-file-identity.js';
import { ANTIGRAVITY_HOOK_KEY, antigravityHookEvents } from '../../../../integrations/antigravity-hooks/hook-source.js';
import {
  append,
  directoryPaths,
  exact,
  identity,
  readSource,
  remove,
  safeDirectory,
  sameFile,
  sameIdentity,
  scan,
  validDirectory,
  write,
  type Context,
  type Identity,
  type Node,
} from './protected-json-file.js';

export type AntigravityHookOwnership = {
  schemaVersion: 1;
  directory: string;
  command: string;
  directories: [string, Identity][];
};

/** Main-only. Original hooks.json may contain private commands; never expose ownership/backup through IPC. */
export type AntigravityHookPlan = Readonly<{
  path: string;
  exists: boolean;
  canApply: boolean;
  addition: AntigravityHookAddition | null;
  original: string | null;
  ownership: AntigravityHookOwnership | null;
}>;

const plans = new WeakMap<AntigravityHookPlan, { context: Context; source: ReturnType<typeof readSource>; text: string }>();
const prop = (node: Node, key: string) => node.members.find(member => member.key === key)?.value;

function handlerMatches(node: Node, command: string): boolean {
  return node.kind === 'object' &&
    node.members.length === 3 &&
    prop(node, 'type')?.value === 'command' &&
    prop(node, 'command')?.value === command &&
    prop(node, 'timeout')?.value === 2;
}

function references(root: Node, command: string): number {
  const marker = /antigravity-normal-[a-f0-9-]{36}/.exec(command)?.[0];
  const visit = (node: Node): number =>
    (typeof node.value === 'string' && (node.value.includes(command) || (marker && node.value.includes(marker))) ? 1 : 0) +
    node.members.reduce((sum, member) => sum + visit(member.value), 0) +
    node.items.reduce((sum, item) => sum + visit(item), 0);
  return visit(root);
}

function matches(root: Node, own: AntigravityHookOwnership): boolean {
  if (root.kind !== 'object') return false;
  const entry = prop(root, ANTIGRAVITY_HOOK_KEY);
  if (!entry || entry.kind !== 'object' || entry.members.length !== antigravityHookEvents.length) return false;
  if (references(root, own.command) !== antigravityHookEvents.length) return false;
  return antigravityHookEvents.every(event => {
    const list = prop(entry, event);
    return list?.kind === 'array' && list.items.length === 1 && handlerMatches(list.items[0]!, own.command);
  });
}

function context(directory: string, saved?: AntigravityHookOwnership): Context {
  if (!validDirectory(directory)) throw new Error('Invalid directory');
  const directories = directoryPaths(directory).map(path => [path, identity(safeDirectory(path))] as [string, Identity]);
  if (saved && (saved.directories.length !== directories.length || directories.some(([path, current], index) =>
      saved.directories[index]?.[0] !== path || !samePersistedIdentity(saved.directories[index]![1], current, path)))) {
    throw new Error('Directory changed');
  }
  return { directory, path: join(directory, 'hooks.json'), pending: join(directory, 'hooks.agent-pet.pending.json'), directories };
}

export function validAntigravityHookOwnership(value: unknown): value is AntigravityHookOwnership {
  return exact(value, ['schemaVersion', 'directory', 'command', 'directories']) &&
    value.schemaVersion === 1 &&
    validDirectory(value.directory) &&
    typeof value.command === 'string' &&
    value.command.length > 0 &&
    value.command.length <= 8192 &&
    Array.isArray(value.directories) &&
    value.directories.length <= 64 &&
    value.directories.every(pair =>
      Array.isArray(pair) && pair.length === 2 &&
      typeof pair[0] === 'string' && pair[1] && typeof pair[1] === 'object' &&
      ['dev', 'ino', 'birthtimeMs', 'uid', 'gid', 'mode'].every(key => typeof pair[1][key] === 'number' && Number.isFinite(pair[1][key])));
}

export function prepareAntigravityUserHook(directory: string, document: string): AntigravityHookPlan {
  let original: string | null = null;
  let exists = false;
  try {
    const parsed: unknown = JSON.parse(document);
    if (!exact(parsed, [ANTIGRAVITY_HOOK_KEY])) throw new Error();
    const expected = scan(document);
    const entry = prop(expected, ANTIGRAVITY_HOOK_KEY);
    if (!entry || entry.kind !== 'object' || entry.members.length !== antigravityHookEvents.length) throw new Error();
    const command = prop(prop(entry, 'SessionStart')!.items[0]!, 'command')?.value;
    if (typeof command !== 'string' || !antigravityHookEvents.every(event => {
      const list = prop(entry, event);
      return list?.kind === 'array' && list.items.length === 1 && handlerMatches(list.items[0]!, command);
    })) throw new Error();

    const ctx = context(directory);
    const source = readSource(ctx);
    original = source.text;
    exists = original !== null;
    const baseText = original ?? '{}';
    const root = scan(baseText);
    if (root.kind !== 'object') throw new Error('Invalid hooks.json');
    if (prop(root, ANTIGRAVITY_HOOK_KEY) || references(root, command)) throw new Error('Existing reference');

    const rawEntry = JSON.stringify(
      Object.fromEntries(antigravityHookEvents.map(event => [event, [{ type: 'command', command, timeout: 2 }]])),
    );
    const text = append(baseText, root, `${JSON.stringify(ANTIGRAVITY_HOOK_KEY)}:${rawEntry}`);
    if (Buffer.byteLength(text) > 65536) throw new Error('Too large');

    const ownership: AntigravityHookOwnership = {
      schemaVersion: 1,
      directory,
      command,
      directories: ctx.directories.map(([path, stat]) => [path, withVolumeIdentity(path, stat)]),
    };
    const addition: AntigravityHookAddition = { type: 'command', command: '[已脱敏，不可执行]', timeout: 2 };
    const plan = Object.freeze(Object.defineProperties(
      { path: ctx.path, exists, canApply: true, addition },
      { original: { value: original }, ownership: { value: ownership } },
    )) as AntigravityHookPlan;
    plans.set(plan, { context: ctx, source, text });
    return plan;
  } catch {
    return Object.freeze(Object.defineProperties(
      { path: join(directory, 'hooks.json'), exists, canApply: false, addition: null },
      { original: { value: null }, ownership: { value: null } },
    )) as AntigravityHookPlan;
  }
}

export function revalidateAntigravityUserHook(plan: AntigravityHookPlan): 'current' | 'stale' | 'failed' {
  const prepared = plans.get(plan);
  if (!prepared) return 'failed';
  try {
    for (const [path, saved] of prepared.context.directories) {
      if (!sameIdentity(saved, identity(fs.lstatSync(path)))) return 'stale';
    }
    let stat: fs.Stats | null;
    try { stat = fs.lstatSync(prepared.context.path); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      stat = null;
    }
    if (prepared.source.stat ? !stat || !sameFile(prepared.source.stat, stat) : stat !== null) return 'stale';
    const current = readSource(prepared.context);
    if (current.text !== prepared.source.text ||
        (prepared.source.stat ? !current.stat || !sameFile(prepared.source.stat, current.stat) : current.stat !== null)) {
      return 'stale';
    }
    return 'current';
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'stale' : 'failed';
  }
}

export function inspectAntigravityUserHook(own: AntigravityHookOwnership): 'current' | 'saved-invalid' {
  try {
    if (!validAntigravityHookOwnership(own)) return 'saved-invalid';
    const source = readSource(context(own.directory, own));
    return source.text !== null && matches(scan(source.text), own) ? 'current' : 'saved-invalid';
  } catch {
    return 'saved-invalid';
  }
}

export function applyAntigravityUserHook(plan: AntigravityHookPlan): boolean {
  const prepared = plans.get(plan);
  plans.delete(plan);
  return !!prepared && !!plan.ownership &&
    write(prepared.context, prepared.source, prepared.text) &&
    inspectAntigravityUserHook(plan.ownership) === 'current';
}

export function withdrawAntigravityUserHook(own: AntigravityHookOwnership): boolean {
  try {
    if (!validAntigravityHookOwnership(own)) return false;
    const ctx = context(own.directory, own);
    const source = readSource(ctx);
    if (source.text === null) return true;
    const root = scan(source.text);
    if (!references(root, own.command)) return true;
    if (!matches(root, own)) return false;
    const index = root.members.findIndex(member => member.key === ANTIGRAVITY_HOOK_KEY);
    if (index < 0) return false;
    const text = remove(source.text, root, index);
    return write(ctx, source, text);
  } catch {
    return false;
  }
}
