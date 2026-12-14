import { resolveIcon } from './material-icons.mjs';

export function FileIcon({ path = '', folder }: { path: string; folder?: 'open' | 'closed' }) {
  return <img className="workspace-file-icon" alt="" width={14} height={14} loading="lazy"
    src={resolveIcon(path, folder)} />;
}
