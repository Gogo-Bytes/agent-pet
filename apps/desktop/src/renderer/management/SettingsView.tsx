import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { defaultPreferences, type ManagementState, type PreferencePatch, type Preferences } from '../../shared/preferences.js';
import { Icon, type IconName } from './components/icons.js';
import './settings.css';

const sections = [
  { id: 'render', label: '画面', title: '画面设置', icon: 'monitor' },
  { id: 'app', label: '软件', title: '软件行为', icon: 'software' },
  { id: 'pet', label: '宠物', title: '桌面宠物', icon: 'pet' },
  { id: 'reminders', label: '提醒', title: '任务提醒', icon: 'bell' },
  { id: 'about', label: '关于', title: '关于 Agent Pet', icon: 'info' },
] as const;
type Section = typeof sections[number]['id'];
type BooleanKey = { [K in keyof Preferences]: Preferences[K] extends boolean ? K : never }[keyof Preferences];
const presets = [
  { name: '省电', fps: 30, resolution: 75, icon: 'leaf' },
  { name: '均衡', fps: 60, resolution: 100, icon: 'gauge' },
  { name: '清晰', fps: 60, resolution: 150, icon: 'sparkles' },
] as const;

type SettingsProps = {
  visible: boolean;
  state: ManagementState | null;
  busy: boolean;
  onChange: (patch: PreferencePatch) => void;
  onLogin: (enabled: boolean) => void;
  onReadState: () => void;
  onReset: (turnOffLogin: boolean) => Promise<void>;
  error?: string;
  onOpenProject?: () => void;
};

export function SettingsView({ visible, state, busy, onChange, onLogin, onReadState, onReset, error, onOpenProject }: SettingsProps) {
  const scrollArea = useRef<HTMLDivElement>(null);
  const categories = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const resetTrigger = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  const [section, setSection] = useState<Section>('render');
  const [resetting, setResetting] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const [resetError, setResetError] = useState('');
  const values = state?.preferences ?? defaultPreferences;
  const disabled = busy || !state;
  const selected = sections.find(item => item.id === section)!;
  const preset = presets.find(item => item.fps === values.fps && item.resolution === values.resolution);
  const [sizeDraft, setSizeDraft] = useState(values.petSize);
  const sizePending = useRef(false);
  const sizeTimer = useRef<number | undefined>(undefined);
  const sizePercent = Math.round(sizeDraft / 140 * 100);
  useEffect(() => { setSizeDraft(values.petSize); sizePending.current = false; }, [values.petSize, state?.preferenceError]);
  useEffect(() => () => { if (sizeTimer.current !== undefined) window.clearTimeout(sizeTimer.current); }, []);
  function previewSize(nextSize: number) {
    sizePending.current = true;
    setSizeDraft(nextSize);
    if (sizeTimer.current !== undefined) window.clearTimeout(sizeTimer.current);
    sizeTimer.current = window.setTimeout(() => {
      sizeTimer.current = undefined;
      if (sizePending.current && !disabled) { sizePending.current = false; update({ petSize: nextSize }); }
    }, 120);
  }
  function commitSize() {
    if (sizeTimer.current !== undefined) { window.clearTimeout(sizeTimer.current); sizeTimer.current = undefined; }
    if (!sizePending.current || disabled) return;
    sizePending.current = false;
    update({ petSize: sizeDraft });
  }
  const login = state?.login.status;
  const failure = error || state?.preferenceError || (section === 'app' ? state?.login.error : null);
  const turnOffLogin = login === 'on';

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!resetting) return;
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, [resetting]);
  useEffect(() => { if (!visible) setResetting(false); }, [visible]);

  useEffect(() => {
    const nav = categories.current;
    if (!visible || !nav || typeof ResizeObserver === 'undefined') return;
    const reveal = () => {
      const selected = nav.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!selected) return;
      const item = selected.getBoundingClientRect(), bounds = nav.getBoundingClientRect();
      if (item.top < bounds.top) nav.scrollTop += item.top - bounds.top;
      else if (item.bottom > bounds.bottom) nav.scrollTop += item.bottom - bounds.bottom;
      if (item.left < bounds.left) nav.scrollLeft += item.left - bounds.left;
      else if (item.right > bounds.right) nav.scrollLeft += item.right - bounds.right;
    };
    const observer = new ResizeObserver(reveal); observer.observe(nav); reveal();
    return () => observer.disconnect();
  }, [visible, section]);

  function endReset() {
    setResetting(false);
    setResetError('');
    requestAnimationFrame(() => {
      if (resetTrigger.current?.closest('[hidden]')) return;
      resetTrigger.current?.focus({ preventScroll: true });
    });
  }
  async function confirmReset() {
    if (resetPending) return;
    setResetPending(true);
    setResetError('');
    try {
      await onReset(turnOffLogin);
      if (!mounted.current) return;
      endReset();
    } catch (cause) {
      if (mounted.current) setResetError(cause instanceof Error ? cause.message : '未能确认设置是否已恢复。');
    } finally {
      if (mounted.current) setResetPending(false);
    }
  }
  function update(patch: PreferencePatch) {
    onChange(patch);
  }
  function toggle(key: BooleanKey, title: string, unavailable = false) {
    return <PreferenceSwitch title={title} checked={values[key]} disabled={disabled || unavailable}
      onChange={() => update({ [key]: !values[key] })} />;
  }
  function chooseSection(value: Section, button: HTMLButtonElement) {
    setSection(value);
    scrollArea.current?.scrollTo({ top: 0 });
    const nav = button.parentElement;
    if (!nav) return;
    const item = button.getBoundingClientRect();
    const bounds = nav.getBoundingClientRect();
    if (item.top < bounds.top) nav.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) nav.scrollTop += item.bottom - bounds.bottom;
    if (item.left < bounds.left) nav.scrollLeft += item.left - bounds.left;
    else if (item.right > bounds.right) nav.scrollLeft += item.right - bounds.right;
  }

  return <section hidden={!visible} className="preferences-page" aria-label="应用偏好" data-section={section}
    onKeyDown={event => { if (event.key.startsWith('Arrow')) event.stopPropagation(); }}>
    <aside className="preferences-sidebar">
      <nav ref={categories} className="preferences-nav" aria-label="设置分类">
        {sections.map(item => <button key={item.id} aria-pressed={section === item.id}
          onClick={event => chooseSection(item.id, event.currentTarget)}>
          <Icon name={item.icon} size={19} />
          <span><strong>{item.label}</strong></span>
          <Icon name="right" size={14} className="preferences-nav-arrow" />
        </button>)}
      </nav>
      <button ref={resetTrigger} className="preferences-reset-trigger" aria-label="恢复默认" title="恢复默认"
        disabled={disabled || resetPending} onClick={() => { setResetError(''); setResetting(true); }}>
        <span className="preferences-reset-icon" aria-hidden="true"><Icon name="replay" size={18} /></span>
        <span>恢复默认</span>
      </button>
    </aside>
    <div ref={scrollArea} className="preferences-content">
      {section !== 'about' && <header className="preferences-heading"><h1>{selected.title}</h1></header>}
      {section === 'about' ? <AboutDocument onOpenProject={onOpenProject} /> : <div className="preferences-controls">
        {section === 'render' && <>
          <div className="render-presets" role="group" aria-label="画质档位">
            {presets.map(item => <button key={item.name} aria-pressed={preset === item} disabled={disabled}
              onClick={() => update({ fps: item.fps, resolution: item.resolution })}>
              <span className="render-preset-top"><Icon name={item.icon} size={23} />
                <span className="render-preset-selected">{preset === item && <Icon name="check" size={14} />}</span>
              </span>
              <strong>{item.name}</strong>
              <span className="render-preset-meta">{item.fps} 帧 · {item.resolution}%</span>
            </button>)}
          </div>
          <details className="render-advanced"><summary>自定义画质<Icon name="right" size={16} /></summary><div>
            <MenuChoice label="每秒最多显示" values={[30, 60, 120]} value={values.fps} suffix="帧" disabled={disabled}
              onChange={value => update({ fps: value as Preferences['fps'] })} />
            <MenuChoice label="画面清晰度" values={[75, 100, 150]} value={values.resolution} suffix="%" disabled={disabled}
              onChange={value => update({ resolution: value as Preferences['resolution'] })} />
          </div></details>
          <MenuGroup title="资源使用" icon="leaf">
            {toggle('pauseHidden', '隐藏窗口时暂停画面')}
          </MenuGroup>
        </>}
        {section === 'app' && <>
          <MenuGroup title="应用入口" icon="monitor"><div className="preference-entry-pair">
            {toggle('tray', '菜单栏图标', !values.dock)}
            {toggle('dock', 'Dock 图标', !values.tray)}
          </div></MenuGroup>
          <MenuGroup title="启动与退出" icon="software">
            {login === 'on' || login === 'off' ? <PreferenceSwitch title="登录时启动" checked={login === 'on'}
              disabled={disabled} onChange={() => onLogin(login === 'off')} /> : login && <div className="preference-row is-disabled">
              <strong>登录时启动</strong>{login === 'unsupported' ? <span>仅限 macOS 应用版</span> : <button className="cfg-secondary" disabled={busy} onClick={onReadState}>重新读取</button>}
            </div>}
            {toggle('startConsole', '启动时打开管理窗口')}
            {toggle('background', '关闭窗口后继续运行')}
          </MenuGroup>
        </>}
        {section === 'pet' && <>
          <div className="preference-size">
            <div><label htmlFor="preference-size">宠物大小</label></div>
            <output htmlFor="preference-size">{sizePercent}<small>%</small></output>
            <input id="preference-size" type="range" min="60" max="140" step="5" value={sizePercent} disabled={disabled}
              style={{ '--range-progress': `${Math.max(0, Math.min(100, (sizePercent - 60) / 80 * 100))}%` } as CSSProperties}
              onChange={event => previewSize(Math.round(Number(event.target.value) * 140 / 100))}
              onPointerUp={commitSize} onBlur={commitSize}
              onKeyUp={event => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) commitSize(); }} />
            <div className="preference-scale"><span>60% · 小</span><span>140% · 大</span></div>
          </div>
          <MenuGroup title="桌面显示" icon="pet">
            {toggle('petVisible', '显示桌面宠物')}
            {toggle('topmost', '始终置顶')}
          </MenuGroup>
          <MenuGroup title="动作与气泡" icon="sparkles">
            {toggle('bubbles', '显示提醒气泡')}
            {toggle('reduced', '减少动画')}
          </MenuGroup>
        </>}
        {section === 'reminders' && <>
          {!values.bubbles && <div className="preference-bubble-note is-muted">
            <Icon name="bell" size={21} /><div><strong>气泡已关闭</strong>
            </div>
            <button disabled={disabled} onClick={() => {
              update({ bubbles: true });
              requestAnimationFrame(() => scrollArea.current?.querySelector<HTMLElement>('[role=switch]:not([disabled])')?.focus({ preventScroll: true }));
            }}>开启气泡<Icon name="right" size={15} /></button>
          </div>}
          <MenuGroup title="任务结果" icon="bell" muted={!values.bubbles}>
            {toggle('completed', '任务完成', !values.bubbles)}
            {toggle('error', '任务出错', !values.bubbles)}
          </MenuGroup>
        </>}
      </div>}
      {busy && <p className="preferences-notice" role="status">正在保存偏好…</p>}
      {failure && <p className="preferences-notice is-error" role="alert">{failure}</p>}
    </div>
    {resetting && <dialog ref={dialog} className="preferences-reset-dialog" aria-labelledby="preferences-reset-title"
      onKeyDown={trapDialogFocus} onCancel={event => { event.preventDefault(); if (!resetPending) endReset(); }}>
      <div className="preferences-reset-art"><Icon name="replay" size={24} /></div>
      <h2 id="preferences-reset-title">{resetError ? '恢复结果' : '恢复默认设置？'}</h2>
      {!resetError && values.petAssetId !== defaultPreferences.petAssetId && <p>宠物预览会切回内置宠物，已有绑定不变。</p>}
      {resetError ? <p className="is-error" role="alert">{resetError}</p> : turnOffLogin ? <p>也会关闭「登录时启动」。</p>
        : login === 'unknown' && <p>「登录时启动」状态未知，这次不改动它。</p>}
      <div><button autoFocus disabled={resetPending} onClick={endReset}>{resetError ? '关闭' : '取消'}</button>
        {!resetError && <button className="preferences-reset-confirm" disabled={resetPending} onClick={() => { void confirmReset(); }}>
          {resetPending ? '正在恢复…' : '恢复默认'}<Icon name="check" size={16} />
        </button>}
      </div>
    </dialog>}
  </section>;
}

function AboutDocument({ onOpenProject }: { onOpenProject: (() => void) | undefined }) {
  return <article className="preferences-about" aria-label="关于 Agent Pet">
    <header className="about-document-header"><h1>Agent Pet</h1>
      <p className="about-document-meta"><span className="about-version">版本 0.1.0</span></p>
    </header>
    <section className="about-document-links">
      <button className="about-project-link" disabled={!onOpenProject} onClick={onOpenProject}>Gogo-Bytes / agent-pet<Icon name="right" /></button>
    </section>
  </article>;
}

function MenuGroup({ title, icon, muted = false, children }: { title: string; icon: IconName; muted?: boolean; children: ReactNode }) {
  return <section className={`preference-group${muted ? ' is-muted' : ''}`} aria-label={title}><header><Icon name={icon} size={18} /><h2>{title}</h2></header><div>{children}</div></section>;
}
function PreferenceSwitch({ title, checked, disabled, onChange }: { title: string; checked: boolean; disabled: boolean; onChange: () => void }) {
  return <div className={`preference-row ${disabled ? 'is-disabled' : ''}`}><span><strong>{title}</strong></span>
    <button className="preference-switch" role="switch" aria-label={title} aria-checked={checked} disabled={disabled} onClick={onChange}>
      <span aria-hidden="true" />
    </button>
  </div>;
}
function MenuChoice({ label, values, value, suffix, disabled, onChange }: { label: string; values: number[]; value: number; suffix: string; disabled: boolean; onChange: (value: number) => void }) {
  return <div className="preference-choice"><span>{label}</span><div role="radiogroup" aria-label={label}>
    {values.map((option, index) => <button key={option} role="radio" aria-checked={value === option} disabled={disabled} tabIndex={value === option ? 0 : -1}
      onClick={() => onChange(option)} onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? values.length - 1 :
          (index + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? values.length - 1 : 1)) % values.length;
        onChange(values[next]!);
        (event.currentTarget.parentElement?.children[next] as HTMLElement)?.focus({ preventScroll: true });
      }}>{option}<small>{suffix}</small></button>)}
  </div></div>;
}
function trapDialogFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab') return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement as HTMLButtonElement))) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement as HTMLButtonElement))) {
    event.preventDefault(); first.focus();
  }
}
