import type { ReactNode } from 'react';

export function ConnectionConsent({ target, children }: {
  target: { path: string; exists: boolean; canApply: boolean }; children: ReactNode;
}) {
  return <>
    {target.canApply && children}
    <dl className="cfg-write-target">
      <dt>{!target.canApply ? '配置文件' : target.exists ? '添加到现有配置' : '将新建配置'}</dt>
      <dd>{target.path}</dd>
    </dl>
  </>;
}
