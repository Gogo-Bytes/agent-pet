import type { ReactNode } from 'react';

export function ConnectionConsent({ target, action, children }: {
  target: { path: string; canApply: boolean }; action: string; children: ReactNode;
}) {
  return <div className="cfg-consent-change">
    <dl className="cfg-write-target">
      <dt>{target.canApply ? action : '配置文件'}</dt><dd><code>{target.path}</code></dd>
    </dl>
    {target.canApply && <p>{children}</p>}
  </div>;
}
