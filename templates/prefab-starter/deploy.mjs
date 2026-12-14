import { existsSync, readFileSync, writeFileSync } from "node:fs";

const target = ".prefab-target.json";
const saved = existsSync(target) ? JSON.parse(readFileSync(target, "utf8")) : {};
const baseUrl = process.env.PREFAB_BASE_URL ?? saved.baseUrl;
const sourceUri = process.env.PREFAB_SOURCE_URI ?? saved.sourceUri;
if (!baseUrl || !sourceUri) throw new Error("Set PREFAB_BASE_URL and PREFAB_SOURCE_URI for the first deploy.");
for (const address of [baseUrl, sourceUri]) {
    const url = new URL(address);
    if (url.username || url.password || url.search || url.hash) throw new Error("Use credential-free target URLs.");
}

const endpoint = baseUrl.replace(/\/$/, "") + "/prefabs/bundle";
const bundle = {
    frontCjs: readFileSync("dist/front.cjs", "utf8"),
    frontCss: readFileSync("dist/front.css", "utf8"),
    schemasCjs: readFileSync("dist/schemas.cjs", "utf8"),
    sourceUri,
};

function names(code) {
    const header = /^\/\/ Prefabs: ([\w ]+)\n/.exec(code);
    if (!header) throw new Error("Cannot verify the prefab list. Refusing to replace the bundle.");
    return header[1].split(" ");
}

const next = names(bundle.schemasCjs);
const current = await fetch(endpoint, { redirect: "error", cache: "no-store" });
if (current.ok) {
    const installed = await current.json();
    if (installed.sourceUri !== sourceUri) throw new Error("The prefab slot belongs to another project.");
    const missing = names(installed.schemasCjs).filter(name => !next.includes(name));
    if (missing.length) throw new Error(`Refusing to remove installed prefabs: ${missing.join(", ")}.`);
} else if (current.status !== 404) {
    throw new Error(`GET /prefabs/bundle failed: HTTP ${current.status}`);
}

const response = await fetch(endpoint, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    redirect: "error",
    body: JSON.stringify(bundle),
});
if (!response.ok) throw new Error(`PUT /prefabs/bundle failed: HTTP ${response.status}`);
if (!existsSync(".gitignore")) writeFileSync(".gitignore", `node_modules/\ndist/\n${target}\n`, { flag: "wx" });
writeFileSync(target, JSON.stringify({ baseUrl, sourceUri }) + "\n");
console.log("Deployed:", next.join(", "), "Reload SiYuan to use the bundle.");
