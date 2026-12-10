import { File, Folder, FolderOpen } from 'lucide-react';


export function FileIcon({ folder }: { folder?: 'open' | 'closed' }) {
  const Icon = folder === 'open' ? FolderOpen : folder === 'closed' ? Folder : File;
  return <Icon className="workspace-file-icon" size={14} aria-hidden="true" />;
}
