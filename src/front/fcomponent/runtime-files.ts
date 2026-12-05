import type { HostCapabilities } from "../../contracts/host-capabilities";

export interface DirectoryEntry { name: string; directory: boolean; }
export const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

interface CommandOptions { signal?: AbortSignal; stdin?: string; accept?: number[] }

export async function command(host: HostCapabilities, runtime: string, cwd: string, argv: string[], options?: CommandOptions) {
    options?.signal?.throwIfAborted();
    const result = await host.exec({ runtime, cwd, argv, ...(options?.stdin !== undefined && { stdin: options.stdin }) });
    options?.signal?.throwIfAborted();
    if (!("exit_code" in result)) throw new Error("Expected buffered command output");
    if (!(options?.accept ?? [0]).includes(result.exit_code)) throw new Error(result.stderr.trim() || `Command exited with code ${result.exit_code}`);
    return result.stdout;
}

const runPython = (host: HostCapabilities, runtime: string, cwd: string, script: string, args: string[], options?: CommandOptions) =>
    command(host, runtime, cwd, ["python3", "-c", script, ...args], options);

export const readFile = (host: HostCapabilities, runtime: string, cwd: string, path: string, signal?: AbortSignal) =>
    runPython(host, runtime, cwd, 'import pathlib,sys; sys.stdout.write(pathlib.Path(sys.argv[1]).read_bytes().decode("utf-8"))', [path], { signal });

export async function listFiles(host: HostCapabilities, runtime: string, cwd: string, path: string, signal?: AbortSignal) {
    const raw = await runPython(host, runtime, cwd,
        'import os,json,sys; print(json.dumps(sorted([{"name":e.name,"directory":e.is_dir()} for e in os.scandir(sys.argv[1])],key=lambda e:(not e["directory"],e["name"]))))', [path], { signal });
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries) || !entries.every((entry: unknown): entry is DirectoryEntry =>
        typeof entry === "object" && entry !== null && "name" in entry && typeof entry.name === "string" &&
        "directory" in entry && typeof entry.directory === "boolean")) throw new Error("Invalid folder listing");
    return entries;
}

export function checkEntryName(name: string) {
    if (!name.trim() || name === "." || name === ".." || /[/\\\0]/.test(name)) throw new Error("Enter a single file or folder name");
    return name;
}

export const createEntry = (host: HostCapabilities, runtime: string, cwd: string, path: string, directory: boolean) =>
    runPython(host, runtime, cwd, `import sys
from pathlib import Path
p=Path(sys.argv[2])
if sys.argv[1]=="folder": p.mkdir()
else: p.open("xb").close()`, [directory ? "folder" : "file", path]);

export const renameEntry = (host: HostCapabilities, runtime: string, cwd: string, path: string, target: string) =>
    runPython(host, runtime, cwd, `import os,sys
from pathlib import Path
source,target=map(Path,sys.argv[1:])
if os.path.lexists(target) and (target.name in os.listdir(target.parent) or not os.path.samefile(source,target)):
    sys.exit("A file or folder already exists with that name")
source.rename(target)`, [path, target]);

export const writeFile = (host: HostCapabilities, runtime: string, cwd: string, path: string, text: string, expected: string | null) => command(host, runtime, cwd, ['python3', '-c', `import json,os,pathlib,sys,tempfile
p=pathlib.Path(sys.argv[1]); d=json.load(sys.stdin)
def current(): return p.read_bytes().decode('utf-8') if p.exists() else None
if current()!=d['expected']: sys.exit('File changed on disk; reopen before saving')
with tempfile.NamedTemporaryFile(mode='wb',dir=p.parent,delete=False) as f:
    tmp=pathlib.Path(f.name)
    try:
        f.write(d['text'].encode('utf-8')); f.flush(); os.fsync(f.fileno())
        if p.exists(): os.chmod(tmp,p.stat().st_mode)
        if current()!=d['expected']: sys.exit('File changed on disk; reopen before saving')
        os.replace(tmp,p)
    finally:
        try: tmp.unlink()
        except FileNotFoundError: pass`, path], { stdin: JSON.stringify({ text, expected }) });
