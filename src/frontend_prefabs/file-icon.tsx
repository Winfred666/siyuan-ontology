import { lazy } from 'react';

const vendorURL0 = "https://esm.sh/lucide-react@1.87.0?external=react,react-dom&exports=File,Folder,FolderOpen";


async function loadFileIcon() {
  const { File, Folder, FolderOpen } = await import(vendorURL0) as typeof import('lucide-react');
  function FileIcon({ folder }: { folder?: 'open' | 'closed' }) {
    const Icon = folder === 'open' ? FolderOpen : folder === 'closed' ? Folder : File;
    return <Icon className="workspace-file-icon" size={14} aria-hidden="true" />;
  }
  return { FileIcon };
}
export const FileIcon = lazy(async () => ({ default: (await loadFileIcon()).FileIcon }));
