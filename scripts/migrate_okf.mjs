import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import fg from 'fast-glob';
import { load, dump, JSON_SCHEMA } from 'js-yaml';

export function nativeProperties(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\s*$/.exec(content);
  if (!match) return null;
  const fields = load(match[1], { schema: JSON_SCHEMA });
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('Expected frontmatter properties.');
  const attrs = {}, structured = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== null && typeof value === 'object') structured[key] = value;
    else attrs[`custom-${key.replaceAll('_', '-').toLowerCase()}`] = value === null ? 'null' : String(value);
  }
  return { attrs, structured };
}

export function viewDocument(text) {
  const parsed = JSON.parse(text);
  const messages = Array.isArray(parsed) ? parsed : [parsed];
  const links = new Set(), notes = new Set();
  let nodeType = 'a2ui';
  for (const message of messages) {
    const surface = message.createSurface;
    if (!surface) continue;
    const meta = surface.metadata?.extensions?.okf;
    if (meta) {
      for (const link of meta.links ?? []) links.add(link);
      if (meta.md_path) notes.add(meta.md_path);
      if (meta.type) nodeType = meta.type;
      delete meta.links;
      delete meta.md_path;
    }
    for (const component of surface.components ?? []) {
      if (component.component === 'Markdown' && component.path) notes.add(component.path);
    }
  }
  const payload = JSON.stringify(messages, null, 2);
  const fence = '`'.repeat(Math.max(3, ...[...payload.matchAll(/`+/g)].map(match => match[0].length + 1)));
  return { markdown: `${fence}json\n${payload}\n${fence}\n`, links: [...links], notes: [...notes], nodeType };
}

export async function migrateOKF(api, views, apply = false) {
  const query = stmt => api('/api/query/sql', { stmt });
  const documents = await query("SELECT id, box, hpath FROM blocks WHERE type = 'd' ORDER BY hpath, id LIMIT -1");
  const resource = documents.filter(doc => doc.hpath === '/resource');
  if (resource.length !== 1) throw new Error('Select a native OKF copy with exactly one /resource document.');
  const notebook = resource[0].box;
  const byPath = new Map(documents.filter(doc => doc.box === notebook).map(doc => [doc.hpath, doc.id]));
  const codes = await query("SELECT c.id, c.root_id, c.content FROM blocks c JOIN blocks d ON d.id = c.root_id WHERE c.type = 'c' AND c.content LIKE '---%' AND d.type = 'd' LIMIT -1");
  const frontmatter = [], skippedFrontmatter = [];
  for (const code of codes) {
    if (!documents.some(doc => doc.id === code.root_id && doc.box === notebook)) continue;
    let properties;
    try { properties = nativeProperties(code.content); }
    catch { skippedFrontmatter.push({ id: code.root_id, reason: 'Invalid YAML; preserved unchanged.' }); continue; }
    if (!properties || !Object.keys(properties.attrs).length) continue;
    const children = await api('/api/block/getChildBlocks', { id: code.root_id });
    if (children?.[0]?.id !== code.id) continue;
    const attrs = await api('/api/attr/getBlockAttrs', { id: code.root_id });
    for (const [key, value] of Object.entries(properties.attrs)) {
      if (attrs[key] !== undefined && attrs[key] !== value) throw new Error(`Conflicting native property ${key} on ${code.root_id}.`);
    }
    frontmatter.push({ ...code, ...properties });
  }
  const files = await fg('**/*.a2ui.json', { cwd: views, onlyFiles: true, followSymbolicLinks: false });
  const imports = await Promise.all(files.sort().map(async path => ({
    path, hpath: '/views/' + path.replace(/\.json$/, ''), ...viewDocument(await readFile(resolve(views, path), 'utf8')),
  })));
  const bySource = new Map(imports.map(view => [view.path, view]));
  const unresolved = [];
  for (const view of imports) {
    view.targets = view.links.map(link => {
      const target = bySource.get(link.replace(/^views\//, '')) ?? bySource.get('nodes/' + link);
      if (!target) unresolved.push(`${view.path}: ${link}`);
      return target?.hpath;
    });
    for (const note of view.notes) {
      const path = '/' + note.replace(/^\//, '').replace(/\.md$/, '');
      if (!byPath.has(path)) unresolved.push(`${view.path}: ${note}`);
      else view.targets.push(path);
    }
    const id = byPath.get(view.hpath);
    if (id) {
      const attrs = await api('/api/attr/getBlockAttrs', { id });
      if (attrs['custom-okf-view-source'] !== view.path) throw new Error(`Existing unmanaged document at ${view.hpath}.`);
      view.complete = attrs['custom-okf-links-migrated'] === '1';
    }
  }
  if (unresolved.length) throw new Error('Unresolved native links:\n' + unresolved.join('\n'));
  const summary = { applied: apply, propertyDocuments: frontmatter.length,
    properties: frontmatter.reduce((sum, block) => sum + Object.keys(block.attrs).length, 0),
    structuredBlocks: frontmatter.filter(block => Object.keys(block.structured).length).length,
    views: imports.length, newViews: imports.filter(view => !byPath.has(view.hpath)).length,
    links: imports.reduce((sum, view) => sum + new Set(view.targets).size, 0), skippedFrontmatter };
  if (!apply) return summary;
  for (const block of frontmatter) {
    await api('/api/attr/setBlockAttrs', { id: block.root_id, attrs: block.attrs });
    const saved = await api('/api/attr/getBlockAttrs', { id: block.root_id });
    if (Object.entries(block.attrs).some(([key, value]) => saved[key] !== value)) throw new Error(`Property verification failed: ${block.root_id}`);
    if (Object.keys(block.structured).length) {
      await api('/api/block/updateBlock', { id: block.id, dataType: 'markdown', data: '```yaml\n---\n' + dump(block.structured) + '---\n```' });
    } else await api('/api/block/deleteBlock', { id: block.id });
  }
  if (!byPath.has('/resource/multica')) {
    const id = await api('/api/filetree/createDocWithMd', { notebook, path: '/resource/multica',
      markdown: '# Multica\n\n[Source](https://github.com/multica-ai/multica)\n' });
    byPath.set('/resource/multica', id);
    await api('/api/attr/setBlockAttrs', { id, attrs: { 'custom-type': 'software' } });
  }
  for (const view of imports) {
    if (byPath.has(view.hpath)) continue;
    const id = await api('/api/filetree/createDocWithMd', { notebook, path: view.hpath, markdown: view.markdown });
    byPath.set(view.hpath, id);
    await api('/api/attr/setBlockAttrs', { id, attrs: { 'custom-type': view.nodeType, 'custom-okf-view-source': view.path } });
  }
  for (const view of imports) {
    if (view.complete) continue;
    const id = byPath.get(view.hpath);
    const existing = await api('/api/export/exportMdContent', { id });
    const links = [...new Set(view.targets)].filter(path => !existing.content.includes(`](siyuan://blocks/${byPath.get(path)})`))
      .map(path => `[${path.replace(/[\[\]\\]/g, '\\$&')}](siyuan://blocks/${byPath.get(path)})`);
    if (links.length) await api('/api/block/appendBlock', { parentID: id, dataType: 'markdown', data: links.join('\n\n') });
    await api('/api/attr/setBlockAttrs', { id, attrs: { 'custom-okf-links-migrated': '1' } });
  }
  await api('/api/sqlite/flushTransaction');
  return { ...summary, multica: byPath.get('/resource/multica') };
}

async function main() {
  const [sessionFile, views, ...flags] = process.argv.slice(2);
  if (!sessionFile || !views || flags.some(flag => flag !== '--apply')) {
    throw new Error('Usage: node scripts/migrate_okf.mjs <owned-preview-session.json> <views-directory> [--apply]');
  }
  const session = JSON.parse(await readFile(sessionFile, 'utf8'));
  if (session.owned !== true || resolve(session.workspace) !== resolve(dirname(sessionFile), 'workspace')) {
    throw new Error('Migration requires an owned native preview copy. The production workspace is forbidden.');
  }
  const conf = JSON.parse(await readFile(resolve(session.workspace, 'conf/conf.json'), 'utf8'));
  const api = async (route, data = {}) => {
    const response = await fetch(session.origin + route, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Token ' + (conf.api?.token ?? '') }, body: JSON.stringify(data) });
    if (!response.ok) throw new Error(`${route}: HTTP ${response.status}`);
    const result = await response.json();
    if (result.code !== 0 || result.truncated) throw new Error(`${route}: ${result.msg || 'Incomplete native response'}`);
    return result.data ?? [];
  };
  console.log(JSON.stringify(await migrateOKF(api, resolve(views), flags.includes('--apply')), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
