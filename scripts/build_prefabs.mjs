import { readdir } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { build } from 'vite';

const dev = process.argv.includes('--dev');
const watch = process.argv.includes('--watch');
const root = resolve('src/frontend_core/fcomponent');
const shared = ['runtime-host', 'openui-environment', 'document-icon'].map(name => resolve(root, name));
const entries = (await readdir(resolve(root, 'prefabs'))).filter(file => file.endsWith('.tsx'))
  .map(file => resolve(root, 'prefabs', file));
entries.push(resolve('src/frontend/siyuan/prefabs/Exec.ts'));
for (const entry of entries) {
  await build({
    configFile: false, publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production') },
    plugins: [{
      name: 'prefab-host-modules', enforce: 'pre',
      resolveId(source, importer) {
        if (!importer || !source.startsWith('.')) return;
        const target = resolve(importer, '..', source).replace(/\.tsx?$/, '');
        const index = shared.indexOf(target);
        if (index !== -1) return { id: `./${basename(shared[index])}`, external: true };
      },
    }, {
      name: 'prefab-styles', enforce: 'post',
      generateBundle: { order: 'post', handler(_, bundle) {
        const css = Object.values(bundle).filter(file => file.type === 'asset' && file.fileName.endsWith('.css'));
        for (const file of Object.values(bundle)) if (file.type === 'chunk' && file.isEntry) {
          file.code += `\nexports.css = ${JSON.stringify(css.map(file => file.source).join('\n'))};\n`;
        }
        for (const file of css) delete bundle[file.fileName];
      } },
    }],
    build: {
      outDir: `${dev ? 'dev' : 'dist'}/prefabs`, emptyOutDir: false, minify: true,
      watch: watch ? {} : null,
      lib: { entry, formats: ['cjs'], fileName: () => `${basename(entry).replace(/\.tsx?$/, '')}.cjs` },
      rollupOptions: {
        external: ['react', 'react/jsx-runtime', '@openuidev/react-lang', 'zod/v4', 'siyuan'],
        output: { inlineDynamicImports: true, exports: 'named' },
      },
    },
  });
}
