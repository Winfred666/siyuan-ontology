import { existsSync, readFileSync } from "node:fs";
import { resolve } from "path";
import { build, defineConfig, type Plugin } from "vite";
import { compileString } from "sass";
import ts from "typescript";
import { viteStaticCopy } from "vite-plugin-static-copy";
import zipPack from "vite-plugin-zip-pack";
import fg from "fast-glob";

import vitePluginYamlI18n from "./yaml-plugin.js";
import { useLiveReload } from "./scripts/siyuan_live_reload.js";

const env = process.env;
const isSrcmap = env.VITE_SOURCEMAP === "inline";
const isDev = env.NODE_ENV === "development";
const buildTarget = env.VITE_BUILD_TARGET === "kernel" ? "kernel" : "app";

const outputDir = isDev ? "dev" : "dist";
const pluginManifest = JSON.parse(readFileSync(resolve(import.meta.dirname, "plugin.json"), "utf8"));
const packageImageTargets = [
    ["icon", "icon.png"],
    ["preview", "preview.png"],
].flatMap(([field, legacyName]) => {
    const fileName = pluginManifest[field] || (existsSync(legacyName) ? legacyName : "");
    return fileName ? [{ src: `./${fileName}`, dest: "./" }] : [];
});
console.log("isDev=>", isDev);
console.log("isSrcmap=>", isSrcmap);
console.log("outputDir=>", outputDir);
console.log("buildTarget=>", buildTarget);

export default defineConfig(buildTarget === "kernel" ? {
    plugins: [runtimePrefabTooling()],
    build: {
        outDir: outputDir,
        emptyOutDir: false,
        minify: true,
        sourcemap: isSrcmap ? "inline" : false,

        lib: {
            entry: resolve(import.meta.dirname, "src/backend/siyuan/index.ts"),
            name: "OntologyKernel",
            fileName: () => "kernel.js",
            formats: ["iife"],
        },
        rollupOptions: {
            plugins: isDev ? [
                watchExternalFiles(["src/backend/siyuan/index.ts"])
            ] : [
                cleanupDistFiles({
                    patterns: ["i18n/*.yaml", "i18n/*.md"],
                    distDir: outputDir
                }),
                zipPack({
                    inDir: "./dist",
                    outDir: "./",
                    outFileName: "package.zip"
                })
            ],

            external: [],

            output: {
                entryFileNames: "kernel.js",
            },
        },
    }
} : {
    resolve: {
        alias: {
            "@": resolve(import.meta.dirname, "src"),
        }
    },

    plugins: [
        vitePluginYamlI18n({
            inDir: "public/i18n",
            outDir: `${outputDir}/i18n`
        }),

        viteStaticCopy({
            targets: [
                ...packageImageTargets,
                { src: "./README*.md", dest: "./" },
                { src: "./docs/*.md", dest: "./docs", rename: { stripBase: true } },
                { src: "./asset/*", dest: "./asset", rename: { stripBase: true } },
                { src: "./plugin.json", dest: "./" },
            ],
        }),
    ],

    define: {
        "process.env.DEV_MODE": JSON.stringify(isDev),
        "process.env.NODE_ENV": JSON.stringify(env.NODE_ENV)
    },

    build: {
        outDir: outputDir,
        emptyOutDir: false,
        minify: true,
        sourcemap: isSrcmap ? "inline" : false,

        lib: {
            entry: resolve(import.meta.dirname, "src/frontend/siyuan/index.ts"),
            fileName: () => "index.js",
            cssFileName: "index",
            formats: ["cjs"],
        },
        rollupOptions: {
            plugins: isDev ? [
                useLiveReload({ outputDir }),
                watchExternalFiles([
                    "public/i18n/**",
                    "./README*.md",
                    "./docs/*.md",
                    "./plugin.json"
                ])
            ] : [],

            external: ["siyuan", "process"],

            output: {
                inlineDynamicImports: true,
                entryFileNames: "[name].js",
                assetFileNames: (assetInfo) => assetInfo.name ?? "asset",
            },
        },
    }
});

function watchExternalFiles(patterns: string[]): Plugin {
    return {
        name: "watch-external",
        async buildStart() {
            const files = await fg(patterns);
            for (const file of files) {
                this.addWatchFile(file);
            }
        }
    };
}

/**
 * Clean up some dist files after compiled
 * @author frostime
 * @param options:
 * @returns
 */
function cleanupDistFiles(options: { patterns: string[], distDir: string }): Plugin {
    const {
        patterns,
        distDir
    } = options;

    return {
        name: "rollup-plugin-cleanup",
        enforce: "post",
        writeBundle: {
            sequential: true,
            order: "post" as "post",
            async handler() {
                const fg = await import("fast-glob");
                const fs = await import("fs");
                // const path = await import('path');

                // Use glob syntax so nested translation files are included.
                const distPatterns = patterns.map(pat => `${distDir}/${pat}`);
                console.debug("Cleanup searching patterns:", distPatterns);

                const files = await fg.default(distPatterns, {
                    dot: true,
                    absolute: true,
                    onlyFiles: false
                });

                // console.info('Files to be cleaned up:', files);

                for (const file of files) {
                    try {
                        if (fs.default.existsSync(file)) {
                            const stat = fs.default.statSync(file);
                            if (stat.isDirectory()) {
                                fs.default.rmSync(file, { recursive: true });
                            } else {
                                fs.default.unlinkSync(file);
                            }
                            console.log(`Cleaned up: ${file}`);
                        }
                    } catch (error) {
                        console.error(`Failed to clean up ${file}:`, error);
                    }
                }
            }
        }
    };
}

function runtimePrefabTooling(): Plugin {
    const id = "virtual:prefab-tooling";
    return {
        name: "runtime-prefab-tooling",
        resolveId: name => name === id ? `\0${id}` : undefined,
        async load(name) {
            if (name !== `\0${id}`) return;
            const files = fg.sync("src/{frontend_prefabs,frontend_core,contracts}/**/*.{ts,tsx,scss,css}")
                .filter(file => !/\.(test|spec)\./.test(file));
            const sources: Record<string, string> = {};
            const shared: Record<string, string> = {};
            const styles: Record<string, string> = {};
            const imports = new Set<string>();
            for (const file of files) {
                this.addWatchFile(resolve(file));
                const source = readFileSync(file, "utf8");
                if (/\.(scss|css)$/.test(file)) {
                    styles[file] = compileString(source, { style: "compressed", loadPaths: [resolve("node_modules")], url: new URL(file, `file://${process.cwd()}/`) }).css;
                } else {
                    if (file.startsWith("src/frontend_prefabs/")) sources[file.slice("src/frontend_prefabs/".length)] = source;
                    else shared[file] = source;
                    for (const imported of ts.preProcessFile(source, true, true).importedFiles) {
                        if (/^(?:@(?:codemirror|lezer|uiw|base-ui)\/|lucide-react$|react-arborist$)/.test(imported.fileName)) imports.add(imported.fileName);
                    }
                }
            }
            const vendors = [...imports].sort();
            const vendorSource = vendors.map((name, i) => `import * as v${i} from ${JSON.stringify(name)};export {v${i} as ${JSON.stringify(name)}};`).join("\n");
            const vendorBuild = await build({
                configFile: false, publicDir: false, logLevel: "error",
                plugins: [{ name: "prefab-vendors", resolveId: name => name === "prefab-vendors" || name === resolve("prefab-vendors") ? "\0prefab-vendors" : undefined,
                    load: name => name === "\0prefab-vendors" ? vendorSource : undefined }],
                define: { "process.env.NODE_ENV": JSON.stringify("production") },
                build: { write: false, minify: true, target: "es2020",
                    lib: { entry: "prefab-vendors", formats: ["cjs"] },
                    rollupOptions: { external: ["react", "react/jsx-runtime", "@openuidev/react-lang", "zod", "zod/v4"],
                        output: { inlineDynamicImports: true, exports: "named" } } },
            });
            const result = Array.isArray(vendorBuild) ? vendorBuild[0] : vendorBuild;
            if (!("output" in result)) throw new Error("Expected a prefab vendor bundle.");
            const vendorCode = result.output.find(file => file.type === "chunk")?.code ?? "";
            return `export const defaults=${JSON.stringify(sources)};export const tooling=${JSON.stringify({ shared, styles, vendors, vendorCode })};`;
        },
    };
}
