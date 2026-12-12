import { lazy, Suspense } from 'react';

const directory = '/plugins/ontology/material-icons/';
type FileIconProps = { path: string; folder?: 'open' | 'closed' };

const MaterialIcon = lazy(async () => {
  const { resolveIcon } = await import(directory + 'resolver.js') as typeof import('./material-icons.mjs');
  return { default: ({ path = '', folder }: FileIconProps) =>
    <img className="workspace-file-icon" alt="" width={14} height={14} loading="lazy"
      src={directory + resolveIcon(path, folder)} data-icon-license={directory + 'LICENSE'} /> };
});

export function FileIcon(props: FileIconProps) {
  return <Suspense fallback={<span className="workspace-file-icon" />}><MaterialIcon {...props} /></Suspense>;
}
