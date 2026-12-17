import { build } from "esbuild";
import { z } from "zod/v4";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const { FILE_BASE_URL, EXEC_BASE_URL } = process.env;
const fileBase = (FILE_BASE_URL || (EXEC_BASE_URL ? EXEC_BASE_URL.replace(/\/+$/, "") + "/fs" : "")).replace(/\/+$/, "");
if (fileBase) {
    const url = new URL(fileBase);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || /[?#]/.test(fileBase)) {
        throw new Error("Use a credential-free HTTP(S) file base URL.");
    }
}

const back = ["@openuidev/lang-core", "zod", "zod/v4"];
const front = ["react", "react/jsx-runtime", "react-dom", "@openuidev/react-lang", "zod", "zod/v4", "./runtime-host"];
const text = z.string().trim().min(1);
const manifest = z.strictObject({
    catalog: z.record(z.string().regex(/^[A-Z]\w*$/), z.strictObject({ description: text })),
    openuiUsageGuidance: text,
    editGuidance: text,
}).parse(JSON.parse(readFileSync("prefab-metadata.json", "utf8")));
const names = Object.keys(manifest.catalog).sort();
if (!names.length) throw new Error("No prefab entries found.");
const files = readdirSync(".");
for (const file of files) {
    const match = /^([A-Z]\w*)\.(?:schema\.ts|tsx|css)$/.exec(file);
    if (match && !Object.hasOwn(manifest.catalog, match[1])) {
        throw new Error(`Missing catalog description for ${match[1]} in prefab-metadata.json.`);
    }
}

function bundle(outfile, platform, externals) {
    const browser = platform === "browser";
    const contents = names.map(name => {
        const source = browser ? name + ".tsx" : name + ".schema.ts";
        const style = browser && files.includes(name + ".css") ? `import "./${name}.css";` : "";
        return `export { ${name} } from "./${source}"; ${style}`;
    }).join("\n");
    return build({
        stdin: { contents, resolveDir: process.cwd() },
        outfile, platform, bundle: true, format: "cjs", minify: true, write: false,
        define: browser ? { FILE_BASE_URL: JSON.stringify(fileBase) } : {},
        plugins: [{
            name: "prefabs",
            setup(builder) {
                builder.onResolve({ filter: /.*/ }, ({ path }) => {
                    if (externals.includes(path)) return { path, external: true };
                    if (!browser && !path.startsWith("./")) {
                        throw new Error(`Unsupported headless import: ${path}`);
                    }
                });
                builder.onLoad({ filter: /material-icon-theme\/dist\/material-icons\.json$/ }, ({ path }) => {
                    const manifest = JSON.parse(readFileSync(path, "utf8"));
                    for (const icon of Object.values(manifest.iconDefinitions)) {
                        const svg = readFileSync(resolve(dirname(path), icon.iconPath));
                        icon.iconPath = "data:image/svg+xml;base64," + svg.toString("base64");
                    }
                    const license = readFileSync(resolve(dirname(path), "../LICENSE"), "utf8");
                    return { contents: `/*! ${license} */\nexport default ${JSON.stringify(manifest)};`, loader: "js" };
                });
            },
        }],
    });
}

const schemas = await bundle("dist/schemas.cjs", "neutral", back);
const ui = await bundle("dist/front.cjs", "browser", front);

const cjs = result => result.outputFiles.find(file => file.path.endsWith(".cjs"));

function definitions(js) {
    const module = { exports: {} };
    const require = createRequire(import.meta.url);
    new Function("module", "exports", "require", js)(module, module.exports,
        id => id === "./runtime-host" ? {} : require(id));
    return module.exports;
}

const schemaFile = cjs(schemas);
const headless = definitions(schemaFile.text);
const views = definitions(cjs(ui).text);
for (const name of names) {
    const schema = headless[name], view = views[name];
    const params = z.toJSONSchema(schema.props, { io: "input" });
    if (schema?.name !== name || view?.name !== name || !view.component ||
        JSON.stringify(params) !== JSON.stringify(z.toJSONSchema(view.props, { io: "input" }))) {
        throw new Error(`Mismatched prefab definitions for ${name}.`);
    }
    manifest.catalog[name].params = params;
}
const banner = JSON.stringify(manifest).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
mkdirSync("dist", { recursive: true });
writeFileSync(schemaFile.path, `// Prefab manifest: ${banner}\n${schemaFile.text}`);
for (const file of ui.outputFiles) writeFileSync(file.path, file.contents);
console.log("Built:", names.join(", "));
