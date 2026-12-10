import * as fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { startAntigravityNormalBridge } from '../../../../integrations/antigravity-hooks/normal-bridge.js';
import { createAntigravityNormalHookDocument } from '../../../../integrations/antigravity-hooks/hook-source.js';
import { privatePath, readPrivateFile, verifyPrivateDirectory } from '../../../../integrations/hook-runtime/private-activation.js';

type BridgeOptions = Parameters<typeof startAntigravityNormalBridge>[0];
type Receipt = {
  schemaVersion: 1;
  configurationId: string;
  executable: string;
  observerExecutable: string;
  files: Record<string, string>;
};

const files = ['activation.json', 'hook.json', 'observer.cjs'] as const;
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

/** Main-only private runtime for Antigravity CLI observation. */
export class AntigravityNormalObserver {
  private bridge: Awaited<ReturnType<typeof startAntigravityNormalBridge>> | undefined;
  private pending: Promise<Awaited<ReturnType<typeof startAntigravityNormalBridge>>> | undefined;
  private opening = false;
  private generation = 0;
  private closed = false;
  private status: 'not-configured' | 'waiting-for-event' | 'observing' | 'stopped' | 'failed' = 'not-configured';
  private sessions = 0;

  constructor(private readonly options: Omit<BridgeOptions, 'onChange'> & {
    directory: string;
    nodeExecutable: string;
    runAsNode: boolean;
    onChange?(): void;
    startBridge?: typeof startAntigravityNormalBridge;
  }) {
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(options.configurationId) ||
        !privatePath(options.directory) ||
        basename(options.directory) !== `antigravity-normal-${options.configurationId}` ||
        !privatePath(options.nodeExecutable)) {
      throw new Error('Invalid Antigravity runtime directory');
    }
  }

  snapshot() {
    return { status: this.status, busy: this.opening, observedSessions: this.sessions };
  }

  private material(name: string) {
    return readPrivateFile(
      join(this.options.directory, name),
      name === 'observer.cjs' ? 512 * 1024 : name === 'hook.json' ? 256 * 1024 : 16384,
    );
  }

  private read(executable = this.options.executable): Receipt {
    verifyPrivateDirectory(this.options.directory);
    const names: string[] = [];
    const folder = fs.opendirSync(this.options.directory);
    try {
      let next: fs.Dirent | null;
      while ((next = folder.readSync()) !== null) {
        names.push(next.name);
        if (names.length > 4) break;
      }
    } finally { folder.closeSync(); }
    if (names.sort().join(',') !== [...files, 'receipt.json'].sort().join(',')) {
      throw new Error('Unknown or pending runtime files');
    }
    const value: unknown = JSON.parse(this.material('receipt.json').toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid runtime receipt');
    const v = value as Receipt;
    if (Object.keys(v).sort().join(',') !== 'configurationId,executable,files,observerExecutable,schemaVersion' ||
        v.schemaVersion !== 1 || v.configurationId !== this.options.configurationId ||
        v.executable !== executable || v.observerExecutable !== this.options.observerExecutable ||
        !v.files || typeof v.files !== 'object' || Array.isArray(v.files) ||
        Object.keys(v.files).sort().join(',') !== [...files].sort().join(',') ||
        files.some(name => v.files[name] !== hash(this.material(name)))) {
      throw new Error('Changed Antigravity runtime');
    }
    const expected = createAntigravityNormalHookDocument(
      this.options.nodeExecutable,
      join(this.options.directory, 'observer.cjs'),
      join(this.options.directory, 'activation.json'),
      this.options.runAsNode,
    );
    if (this.material('hook.json').toString('utf8') !== expected) throw new Error('Hook command changed');
    return v;
  }

  private async open() {
    const generation = this.generation;
    const pending = (this.options.startBridge ?? startAntigravityNormalBridge)({
      ...this.options,
      onChange: state => {
        if (this.closed || generation !== this.generation) return;
        this.sessions = state.observedSessions;
        this.status = this.sessions ? 'observing' : 'waiting-for-event';
        this.options.onChange?.();
      },
    });
    this.pending = pending;
    try {
      const bridge = await pending;
      if (this.closed || generation !== this.generation) {
        await bridge.stop();
        throw new Error('Antigravity receiver start cancelled');
      }
      this.bridge = bridge;
      return bridge;
    } finally {
      if (this.pending === pending) this.pending = undefined;
    }
  }

  async initialize(observerSource: string): Promise<boolean> {
    if (this.opening || this.bridge || this.closed || !observerSource || Buffer.byteLength(observerSource) > 512 * 1024) return false;
    this.opening = true;
    ++this.generation;
    try {
      verifyPrivateDirectory(dirname(this.options.directory));
      fs.mkdirSync(this.options.directory, { mode: 0o700 });
      verifyPrivateDirectory(this.options.directory);
      const bridge = await this.open();
      const materials = {
        'observer.cjs': observerSource,
        'activation.json': bridge.activation,
        'hook.json': createAntigravityNormalHookDocument(
          this.options.nodeExecutable,
          join(this.options.directory, 'observer.cjs'),
          join(this.options.directory, 'activation.json'),
          this.options.runAsNode,
        ),
      };
      for (const [name, text] of Object.entries(materials)) {
        fs.writeFileSync(join(this.options.directory, name), text, { flag: 'wx', mode: 0o600 });
      }
      const receipt: Receipt = {
        schemaVersion: 1,
        configurationId: this.options.configurationId,
        executable: this.options.executable,
        observerExecutable: this.options.observerExecutable,
        files: Object.fromEntries(Object.entries(materials).map(([name, text]) => [name, hash(text)])),
      };
      fs.writeFileSync(join(this.options.directory, 'receipt.json'), JSON.stringify(receipt), { flag: 'wx', mode: 0o600 });
      this.read();
      this.status = 'waiting-for-event';
      return true;
    } catch {
      await this.fail();
      return false;
    } finally {
      this.opening = false;
    }
  }

  async restore(rebind?: { previous: string; revalidate(): Promise<void> }): Promise<boolean> {
    if (this.opening || this.bridge || this.closed) return false;
    this.opening = true;
    ++this.generation;
    try {
      const receipt = this.read(rebind?.previous);
      const before = this.material('receipt.json');
      const bridge = await this.open();
      if (rebind) await rebind.revalidate();
      this.read(rebind?.previous);
      if (!before.equals(this.material('receipt.json'))) throw new Error('Runtime changed during restore');
      const activation = bridge.activation;
      const next = {
        ...receipt,
        executable: this.options.executable,
        files: { ...receipt.files, 'activation.json': hash(activation) },
      };
      const pending = join(this.options.directory, '.pending');
      fs.writeFileSync(pending, '', { flag: 'wx', mode: 0o600 });
      for (const [name, text] of [['activation.json', activation], ['receipt.json', JSON.stringify(next)]] as const) {
        const temporary = join(this.options.directory, `.next-${randomUUID()}`);
        fs.writeFileSync(temporary, text, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, join(this.options.directory, name));
      }
      fs.unlinkSync(pending);
      this.read();
      this.status = 'waiting-for-event';
      return true;
    } catch {
      await this.fail();
      return false;
    } finally {
      this.opening = false;
    }
  }

  private async fail(): Promise<void> {
    const bridge = this.bridge;
    this.bridge = undefined;
    this.sessions = 0;
    await bridge?.stop();
    this.status = this.closed ? 'stopped' : 'failed';
  }

  async stop(): Promise<void> {
    this.closed = true;
    ++this.generation;
    const bridge = this.bridge;
    const pending = this.pending;
    this.bridge = undefined;
    this.sessions = 0;
    this.status = 'stopped';
    await bridge?.stop();
    if (pending) await pending.then(value => value.stop(), () => {});
  }
}
