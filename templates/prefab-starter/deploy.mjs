import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { pathToFileURL } from "node:url";

const target = ".prefab-target.json";
const saved = existsSync(target) ? JSON.parse(readFileSync(target, "utf8")) : {};
const baseUrl = process.env.PREFAB_BASE_URL ?? saved.baseUrl;
const sourceUri = `file://${hostname()}${pathToFileURL(process.cwd()).pathname}`;
if (!baseUrl) throw new Error("Set PREFAB_BASE_URL for the first deploy.");
const url = new URL(baseUrl);
if (url.username || url.password || url.search || url.hash) throw new Error("Use a credential-free target URL.");

const endpoint = baseUrl.replace(/\/$/, "") + "/prefabs/bundle";
const built = file => readFileSync(new URL("./dist/" + file, import.meta.url), "utf8");
const bundle = {
    frontCjs: built("front.cjs"),
    frontCss: built("front.css"),
    schemasCjs: built("schemas.cjs"),
    sourceUri,
};

function names(code) {
    const header = /^\/\/ Prefab manifest: (.+)\r?\n/.exec(code);
    const catalog = header && JSON.parse(header[1]).catalog;
    const entries = Object.keys(catalog ?? {});
    if (!entries.length || entries.some(name => !/^[A-Z]\w*$/.test(name))) {
        throw new Error("Cannot verify the prefab manifest. Refusing to replace the bundle.");
    }
    return entries;
}

const next = names(bundle.schemasCjs);
const current = await fetch(endpoint, { redirect: "error", cache: "no-store" });
if (current.ok) {
    const installed = await current.json();
    const moved = saved.baseUrl === baseUrl && saved.sourceUri && installed.sourceUri === saved.sourceUri;
    if (installed.sourceUri !== sourceUri && !moved) throw new Error("The prefab slot belongs to another project.");
    const missing = names(installed.schemasCjs).filter(name => !next.includes(name));
    if (missing.length) throw new Error(`Refusing to remove installed prefabs: ${missing.join(", ")}.`);
} else if (current.status !== 404) {
    throw new Error(`GET /prefabs/bundle failed: HTTP ${current.status}`);
}

if (!existsSync(".git")) {
    if (spawnSync("git", ["rev-parse", "--show-toplevel"]).status === 0) {
        throw new Error("Deploy from a standalone prefab repository, not a subdirectory of another repository.");
    }
    execFileSync("git", ["init", "--quiet"]);
}
const hook = ".git/hooks/post-commit";
const launcher = "#!/bin/sh\nexec bash post-commit.sh\n";
if (execFileSync("git", ["rev-parse", "--git-path", "hooks/post-commit"], { encoding: "utf8" }).trim() !== hook ||
    (existsSync(hook) && readFileSync(hook, "utf8") !== launcher)) {
    throw new Error("Refusing to replace existing Git hooks.");
}
if (!existsSync(hook)) {
    mkdirSync(".git/hooks", { recursive: true });
    writeFileSync(hook, launcher, { flag: "wx", mode: 0o755 });
}

const response = await fetch(endpoint, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    redirect: "error",
    body: JSON.stringify(bundle),
});
if (!response.ok) throw new Error(`PUT /prefabs/bundle failed: HTTP ${response.status}`);
if (spawnSync("git", ["check-ignore", "--quiet", target]).status === 1) {
    appendFileSync(".gitignore", `\nnode_modules/\ndist/\n${target}\n`);
}
writeFileSync(target, JSON.stringify({ baseUrl, sourceUri }) + "\n");
console.log("Deployed:", next.join(", "), "Reload SiYuan to use the bundle.");
