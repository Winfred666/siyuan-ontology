import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function checkRelease(pkg, plugin, runtimeVersion, tag) {
  if (pkg.name !== 'ontology' || plugin.name !== 'ontology') {
    throw new Error('Package and plugin identity must be ontology');
  }
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(pkg.version)
      || pkg.version !== plugin.version || pkg.version !== runtimeVersion) {
    throw new Error('Package, plugin and Python companion must have the same stable x.y.z version');
  }
  if (tag !== undefined && tag !== `v${pkg.version}`) {
    throw new Error(`Milestone tag must be v${pkg.version}; received ${tag}`);
  }
  return pkg.version;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = name => JSON.parse(readFileSync(name, 'utf8'));
  const runtimeVersion = execFileSync('uv', ['version', '--project', 'scripts/runtime', '--short'], { encoding: 'utf8' }).trim();
  console.log(checkRelease(read('package.json'), read('plugin.json'), runtimeVersion, process.argv[2]));
}
