import { z } from "zod/v4";
import { mutate } from "swr";
import { runExec } from "./Exec";
import { absolutePath, fileUrl } from "./media-url";

const listing = z.array(z.object({ name: z.string(), isDir: z.boolean() }));
export type DirectoryEntry = z.infer<typeof listing>[number];
export const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export async function command(runtime: string, cwd: string, argv: string[], { signal }: { signal?: AbortSignal } = {}) {
    signal?.throwIfAborted();
    const result = await runExec({ runtime, cwd, argv }, signal);
    signal?.throwIfAborted();
    if (result.exit_code !== 0) throw new Error(result.stderr.trim() || `Command exited with code ${result.exit_code}`);
    return result.stdout;
}

async function request(url: string, options: RequestInit) {
    const response = await fetch(url, { redirect: "error", ...options });
    if (response.status === 412) throw new Error("File changed on disk; reopen before saving");
    if (!response.ok) throw new Error(`File request failed (HTTP ${response.status}).`);
    return response;
}

function editTag(response: Response) {
    const tag = response.headers.get("ETag");
    if (!tag?.startsWith('"')) throw new Error("Missing file revision.");
    return tag;
}

export async function readFile(runtime: string, cwd: string, path: string, signal?: AbortSignal) {
    const response = await request(fileUrl(runtime, cwd, path) + "?edit=true", { signal });
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await response.arrayBuffer());
    return { text, etag: editTag(response) };
}

export async function readText(runtime: string, cwd: string, path: string, signal?: AbortSignal) {
    const response = await request(fileUrl(runtime, cwd, path), { signal });
    return response.text();
}

export async function writeFile(runtime: string, cwd: string, path: string, text: string, etag: string) {
    const tag = editTag(await request(fileUrl(runtime, cwd, path), {
        method: "PUT", headers: { "If-Match": etag }, body: text,
    }));
    const file = absolutePath(cwd, path);
    void mutate(key => {
        if (!Array.isArray(key)) return false;
        const [view, name, base, selected, staged, , revision] = key;
        if (name !== runtime) return false;
        if (view === "media") return base === file;
        if (view === "git-status") return file.startsWith(base + "/");
        return view === "git-diff" && !staged && !revision && absolutePath(base, selected) === file;
    });
    return tag;
}

export async function readJson(runtime: string, cwd: string, path: string, signal?: AbortSignal): Promise<unknown> {
    const response = await request(fileUrl(runtime, cwd, path), { signal });
    return response.json();
}

export async function listFiles(runtime: string, cwd: string, path: string, signal?: AbortSignal) {
    return listing.parse(await readJson(runtime, cwd, path, signal));
}

export function checkEntryName(name: string) {
    if (!name.trim() || name === "." || name === ".." || /[/\\\0]/.test(name)) throw new Error("Enter a single file or folder name");
    return name;
}

export const createEntry = (runtime: string, cwd: string, path: string, directory: boolean) =>
    directory ? command(runtime, cwd, ["mkdir", "--", path])
        : request(fileUrl(runtime, cwd, path), { method: "PUT", headers: { "If-None-Match": "*" }, body: "" });

export const deleteEntry = (runtime: string, cwd: string, path: string, directory: boolean) =>
    command(runtime, cwd, ["python3", "-c", `import shutil,sys
from pathlib import Path
p=Path(sys.argv[1])
if sys.argv[2]=="folder" and not p.is_symlink(): shutil.rmtree(p)
else: p.unlink()`, path, directory ? "folder" : "file"]);

export const renameEntry = (runtime: string, cwd: string, path: string, target: string) =>
    command(runtime, cwd, ["python3", "-c", `import os,sys
from pathlib import Path
source,target=map(Path,sys.argv[1:])
if os.path.lexists(target) and (target.name in os.listdir(target.parent) or not os.path.samefile(source,target)):
    sys.exit("A file or folder already exists with that name")
source.rename(target)`, path, target]);
