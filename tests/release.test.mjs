import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';
import { checkRelease } from '../scripts/check_release.mjs';

const pkg = { name: 'ontology', version: '1.2.3' };
const plugin = { ...pkg };

test('rolling and milestone versions align across frontend, kernel manifest and companion', () => {
  assert.equal(checkRelease(pkg, plugin, '1.2.3'), '1.2.3');
  assert.equal(checkRelease(pkg, plugin, '1.2.3', 'v1.2.3'), '1.2.3');
  for (const tag of ['rolling', 'v1.2.4', '1.2.3', 'v1.2.3-beta.1', '']) {
    assert.throws(() => checkRelease(pkg, plugin, '1.2.3', tag), /Milestone tag/);
  }
  assert.throws(() => checkRelease(pkg, { ...plugin, version: '1.2.4' }, '1.2.3'), /same stable/);
  assert.throws(() => checkRelease(pkg, plugin, '0.0.0'), /same stable/);
  for (const version of ['01.2.3', '1.2', '1.2.3-beta.1', '1.2.3+meta']) {
    assert.throws(() => checkRelease({ ...pkg, version }, { ...plugin, version }, version), /stable/);
  }
  assert.throws(() => checkRelease(pkg, { ...plugin, name: 'other-plugin' }, '1.2.3'), /identity/);
});

test('version updater rejects invalid input without changing manifests', () => {
  const root = mkdtempSync(join(tmpdir(), 'ontology-version-'));
  try {
    for (const file of ['package.json', 'plugin.json']) writeFileSync(join(root, file), JSON.stringify(pkg));
    const result = spawnSync(process.execPath, [resolve('scripts/update_version.js'), '1.2.3-beta.1'], { cwd: root });
    assert.notEqual(result.status, 0);
    assert.deepEqual(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), pkg);
    assert.deepEqual(JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8')), plugin);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('repository manifests and locked companion pass the release CLI', () => {
  const version = JSON.parse(readFileSync('plugin.json', 'utf8')).version;
  assert.equal(execFileSync(process.execPath, ['scripts/check_release.mjs', `v${version}`], { encoding: 'utf8' }).trim(), version);
  assert.notEqual(spawnSync(process.execPath, ['scripts/check_release.mjs', 'v999.0.0']).status, 0);
});

test('release channels reuse the complete tested package and keep latest stable separate', () => {
  const workflow = load(readFileSync('.github/workflows/release.yml', 'utf8'));
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch']);
  const inputs = workflow.on.workflow_dispatch.inputs;
  assert.deepEqual(inputs.channel.options, ['rolling', 'milestone']);
  assert.equal(inputs.channel.required, true);
  assert.equal(inputs.tag.required, false);
  assert.ok(workflow.concurrency.group.includes('rolling'));
  const steps = workflow.jobs.build.steps;
  assert.ok(steps.some(step => step.uses === 'astral-sh/setup-uv@v9'));
  assert.ok(steps.some(step => step.run === 'pnpm install --frozen-lockfile'));
  assert.ok(steps.some(step => step.run === 'pnpm build && pnpm check:package'));
  const publish = steps.filter(step => step.uses === 'ncipollo/release-action@v1');
  const [rolling, milestone] = publish;
  assert.equal(rolling.with.tag, 'rolling');
  assert.equal(rolling.with.prerelease, true);
  assert.equal(rolling.with.makeLatest, false);
  assert.equal(rolling.with.replacesArtifacts, true);
  assert.equal(milestone.with.prerelease, false);
  assert.equal(milestone.with.allowUpdates, false);
  assert.equal(milestone.with.makeLatest, true);
  assert.notEqual(rolling.if, milestone.if);
  for (const step of publish) assert.equal(step.with.artifacts, 'package.zip');
  assert.ok(steps.some(step => step.run?.includes('git push --force origin refs/tags/rolling')));
  assert.ok(steps.some(step => step.run?.includes('git rev-parse HEAD')));
  assert.equal(rolling.if, "inputs.channel == 'rolling'");
  assert.equal(milestone.if, "inputs.channel == 'milestone'");
  assert.ok(steps.some(step => step.run?.includes('git merge-base --is-ancestor HEAD origin/main')));
  assert.ok(!steps.some(step => /zip -r/.test(step.run || '')));
});
