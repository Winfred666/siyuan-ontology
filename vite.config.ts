import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "path";
import { build, defineConfig, type Plugin } from "vite";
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
    plugins: [kernelOpenUI()],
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
    base: `/plugins/${pluginManifest.name}/`,
    resolve: {
        alias: {
            "@": resolve(import.meta.dirname, "src"),
        }
    },

    plugins: [
        optionalOpenUI(),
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
                codeSplitting: false,
                entryFileNames: "[name].js",
                assetFileNames: ({ name, originalFileNames }) =>
                    originalFileNames.some(file => file.endsWith("/@d2lang/d2/dist/browser/index.js"))
                        ? "asset/d2.js"
                        : name?.startsWith("optional-") ? "asset/[name]-[hash][extname]" : name ?? "asset",
            },
        },
    }
});

function optionalOpenUI(): Plugin {
    return {
        name: "openui-extras",
        async transform(code, id) {
            const iconMap = id.endsWith("/lucide-react/dynamicIconImports.mjs");
            const library = id.endsWith("/@openuidev/react-ui/dist/genui-lib/index.mjs");
            if (!iconMap && !library && !id.endsWith("/react-syntax-highlighter/dist/esm/prism.js")) return;

            const asset = (name: string, source: string) => {
                const ref = this.emitFile({ type: "asset", name: `optional-${name}.js`, source });
                return `
                    const url = import.meta.env.BASE_URL + "${this.getFileName(ref)}";
                    let loading;
                    const loadExtra = () => loading ??= import(url);
                `;
            };
            if (iconMap) {
                const icons = (await import(pathToFileURL(id).href)).default;
                const names = Object.keys(icons);
                const nodes = await Promise.all(names.map(async name => (await icons[name]()).__iconNode));
                if (nodes.some(node => !node)) this.error("Missing Lucide icon data");
                return asset("icons", `export default ${JSON.stringify(nodes)}`) + `
                    import { createLucideIcon } from "lucide-react";
                    export default Object.fromEntries(${JSON.stringify(names)}.map((name, i) => [name, async () => ({
                        default: createLucideIcon(name, (await loadExtra()).default[i])
                    })]));
                `;
            }

            const dependency = library ? "rehype-katex" : "refractor/all";
            const entry = await this.resolve(dependency, id);
            if (!entry) this.error(`Cannot find ${dependency}`);
            const result = await build({
                configFile: false,
                logLevel: "error",
                build: {
                    write: false,
                    lib: { entry: entry.id, formats: ["es"] },
                    rolldownOptions: { output: { codeSplitting: false } },
                },
            });
            if (!Array.isArray(result)) this.error("Expected a Vite library build");
            const [chunk] = result[0].output;
            if (library) return asset("katex", chunk.code) + code
                .replace("/dist/cjs/styles/prism/", "/dist/esm/styles/prism/")
                .replace('import("rehype-katex")', 'loadExtra().catch(() => ({}))');
            return asset("prism", chunk.code) + `
                import asyncHighlighter from "./async-syntax-highlighter.js";
                export default asyncHighlighter({
                    loader: () => loadExtra().then(m => m.refractor, () => null),
                    noAsyncLoadingLanguages: true,
                });
            `;
        },
    };
}

function kernelOpenUI(): Plugin {
    return {
        name: "kernel-openui",
        transform(code, id) {
            if (!id.endsWith("/@openuidev/react-ui/dist/genui-lib/index.mjs")) return;
            const headless = [
                'import { action, createLibrary, defineComponent, markReactive } from "@openuidev/lang-core";',
                'import { z } from "zod/v4";',
                'function reactive(schema) { markReactive(schema); return schema; }',
            ];
            for (const node of this.parse(code).body) {
                if (node.type === "FunctionDeclaration" && node.id?.name.endsWith("Schema")) {
                    headless.push(code.slice(node.start, node.end));
                }
                if (node.type !== "VariableDeclaration") continue;
                const { id: name, init } = node.declarations[0];
                if (name.type !== "Identifier" || !init) continue;
                if (init.type === "CallExpression" && init.callee.type === "Identifier" && init.callee.name === "defineComponent") {
                    const config = init.arguments[0];
                    if (config.type !== "ObjectExpression") throw new Error("Expected an OpenUI definition");
                    const renderer = config.properties.find(prop => prop.type === "Property" && prop.key.type === "Identifier" && prop.key.name === "component");
                    if (renderer?.type !== "Property") throw new Error("Missing OpenUI renderer");
                    headless.push(code.slice(node.start, renderer.value.start) + "null" + code.slice(renderer.value.end, node.end));
                } else if (code.startsWith("z.", init.start) || code.startsWith("action()", init.start) ||
                    name.name === "openuiComponentGroups" || name.name === "openuiLibrary") {
                    headless.push(code.slice(node.start, node.end));
                }
                if (name.name === "openuiLibrary") break;
            }
            return headless.join("\n") + "\nexport { openuiLibrary };";
        },
    };
}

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

                const distPatterns = patterns.map(pat => `${distDir}/${pat}`);
                console.debug("Cleanup searching patterns:", distPatterns);

                const files = await fg.default(distPatterns, {
                    dot: true,
                    absolute: true,
                    onlyFiles: false
                });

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
