import type { Manifest } from 'material-icon-theme';
import manifest from 'material-icon-theme/dist/material-icons.json' with { type: 'json' };

const { iconDefinitions, file, fileExtensions, fileNames, folder, folderExpanded, folderNames, folderNamesExpanded } = manifest;
const definitions: NonNullable<Manifest['iconDefinitions']> = iconDefinitions;

function lookup(icons: Record<string, string>, key: string) {
  return Object.prototype.hasOwnProperty.call(icons, key) ? icons[key] : undefined;
}

function fileIcon(name: string) {
  const named = lookup(fileNames, name);
  if (named) return named;
  for (let dot = name.indexOf('.'); dot !== -1; dot = name.indexOf('.', dot + 1)) {
    const extension = lookup(fileExtensions, name.slice(dot + 1));
    if (extension) return extension;
  }
  return file;
}

export function resolveIcon(path: string, state?: 'open' | 'closed') {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const id = state === 'open' ? lookup(folderNamesExpanded, name) ?? folderExpanded
    : state === 'closed' ? lookup(folderNames, name) ?? folder : fileIcon(name);
  const asset = definitions[id]?.iconPath.split('/').pop();
  const fallback = state === 'open' ? folderExpanded : state === 'closed' ? folder : file;
  return asset ?? fallback + '.svg';
}
