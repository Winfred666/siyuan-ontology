import { build } from "esbuild";
import { z } from "zod/v4";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const back = ["@openuidev/lang-core", "zod", "zod/v4"];
const front = ["react", "react/jsx-runtime", "react-dom", "@openuidev/react-lang", "zod", "zod/v4", "./runtime-host"];
const files = readdirSync(".");
const names = [...new Set(files.flatMap(file => {
    const match = /^([A-Z]\w*)\.(?:schema\.ts|tsx|css)$/.exec(file);
    return match ? [match[1]] : [];
}))].sort();
if (!names.length) throw new Error("No prefab entries found.");
for (const name of names) {
    if (!files.includes(name + ".schema.ts") || !files.includes(name + ".tsx")) {
        throw new Error(`Expected both ${name}.schema.ts and ${name}.tsx.`);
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
        banner: { js: "// Prefabs: " + names.join(" ") },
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

function definitions(result) {
    const module = { exports: {} };
    const require = createRequire(import.meta.url);
    const js = result.outputFiles.find(file => file.path.endsWith(".cjs")).text;
    new Function("module", "exports", "require", js)(module, module.exports,
        id => id === "./runtime-host" ? {} : require(id));
    return module.exports;
}

const headless = definitions(schemas);
const views = definitions(ui);
for (const name of names) {
    const schema = headless[name], view = views[name];
    if (schema?.name !== name || view?.name !== name || !view.component ||
        JSON.stringify(z.toJSONSchema(schema.props)) !== JSON.stringify(z.toJSONSchema(view.props))) {
        throw new Error(`Mismatched prefab definitions for ${name}.`);
    }
}
mkdirSync("dist", { recursive: true });
for (const file of [...schemas.outputFiles, ...ui.outputFiles]) writeFileSync(file.path, file.contents);
console.log("Built:", names.join(", "));
