import type { Manifest } from 'material-icon-theme';
import manifest from 'material-icon-theme/dist/material-icons.json' with { type: 'json' };

const { iconDefinitions, file, fileExtensions, fileNames } = manifest;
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

export function resolveIcon(path: string) {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  return definitions[fileIcon(name)].iconPath;
}
