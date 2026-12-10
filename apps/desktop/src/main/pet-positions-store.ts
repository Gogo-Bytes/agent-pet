import * as fs from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export type PetPosition = { x: number; y: number };

const MAX_BYTES = 16 * 1024;
const MAX_ENTRIES = 64;
const FLUSH_DELAY_MS = 250;

function isValidCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 100_000;
}

function parsePositions(value: unknown): Map<string, PetPosition> {
  const result = new Map<string, PetPosition>();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  const record = value as { schemaVersion?: unknown; positions?: unknown };
  if (record.schemaVersion !== 1 || !record.positions || typeof record.positions !== 'object' || Array.isArray(record.positions)) {
    return result;
  }
  for (const [id, point] of Object.entries(record.positions as Record<string, unknown>)) {
    if (!id || id.length > 128 || !point || typeof point !== 'object' || Array.isArray(point)) continue;
    const { x, y } = point as { x?: unknown; y?: unknown };
    if (!isValidCoordinate(x) || !isValidCoordinate(y)) continue;
    result.set(id, { x, y });
    if (result.size >= MAX_ENTRIES) break;
  }
  return result;
}

/** Main-only, non-secret per-configuration desktop anchor positions. */
export class PetPositionsStore {
  private readonly positions: Map<string, PetPosition>;
  private dirty = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly path: string) {
    this.positions = this.read();
  }

  private read(): Map<string, PetPosition> {
    let fd: number | undefined;
    try {
      const nonblock = process.platform === 'win32' ? 0 : fs.constants.O_NONBLOCK;
      fd = fs.openSync(this.path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | nonblock);
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size > MAX_BYTES) return new Map();
      const buffer = Buffer.alloc(MAX_BYTES + 1);
      const count = fs.readSync(fd, buffer, 0, buffer.length, 0);
      if (count > MAX_BYTES) return new Map();
      return parsePositions(JSON.parse(buffer.subarray(0, count).toString('utf8')));
    } catch {
      return new Map();
    } finally {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch { /* Ignore close failure on read-only fallback. */ }
      }
    }
  }

  get(id: string): PetPosition | undefined {
    const point = this.positions.get(id);
    return point ? { ...point } : undefined;
  }

  set(id: string, point: PetPosition): void {
    if (!id || id.length > 128) return;
    const next = { x: Math.round(point.x), y: Math.round(point.y) };
    if (!isValidCoordinate(next.x) || !isValidCoordinate(next.y)) return;
    const current = this.positions.get(id);
    if (current && current.x === next.x && current.y === next.y) return;
    this.positions.delete(id);
    this.positions.set(id, next);
    while (this.positions.size > MAX_ENTRIES) {
      const oldest = this.positions.keys().next().value;
      if (oldest === undefined) break;
      this.positions.delete(oldest);
    }
    this.dirty = true;
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, FLUSH_DELAY_MS);
    this.timer.unref();
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (!this.dirty) return;
    const payload = JSON.stringify({ schemaVersion: 1, positions: Object.fromEntries(this.positions) }) + '\n';
    const temp = `${this.path}.${randomUUID()}.tmp`;
    let fd: number | undefined;
    try {
      fs.mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
      fd = fs.openSync(temp, 'wx', 0o600);
      fs.writeFileSync(fd, payload);
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(temp, this.path);
      this.dirty = false;
    } catch {
      /* Position persistence is best-effort and must not block desktop interaction or quit. */
    } finally {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch { /* Ignore close failure after write error. */ }
      }
      try { fs.unlinkSync(temp); } catch { /* Successful rename leaves no temporary file. */ }
    }
  }
}
