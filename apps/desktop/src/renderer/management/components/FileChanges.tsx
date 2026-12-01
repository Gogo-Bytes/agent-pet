export function FileChanges({ root, file, directories }: { root: string; file: string; directories: readonly string[] }) {
  const prefix = root.endsWith('/') ? root : `${root}/`;
  const relative = (path: string) => path.startsWith(prefix) ? path.slice(prefix.length) : path;
  return <div className="cfg-file-changes">
    <span>{directories.includes(root) ? '将新建配置文件夹' : '配置文件夹'}</span><code className="cfg-file-root">{root}</code>
    <ul>{directories.filter(path => path !== root).map(path => <li key={path}>新建文件夹 <code>{relative(path)}/</code></li>)}
      <li>新建 pi 扩展 <code>{relative(file)}</code></li></ul>
  </div>;
}
