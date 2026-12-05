import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const prompt = createInterface({ input: stdin, output: stdout });
try {
  const version = process.argv[2] || await prompt.question('New milestone version (x.y.z): ');
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error('Expected a stable x.y.z version');
  }
  execFileSync('uv', ['version', '--project', 'scripts/runtime', '--no-sync', version], { stdio: 'inherit' });
  for (const path of ['package.json', 'plugin.json']) {
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
  }
  console.log(`Aligned package, plugin and Python companion at ${version}`);
} finally {
  prompt.close();
}
