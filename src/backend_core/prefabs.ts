import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

const explorerHelpers = [
    "code-input.tsx", "explorer-tree.css", "explorer-tree.tsx",
    "file-editor.tsx", "file-explorer.tsx", "file-icon.tsx",
    "runtime-files.ts", "runtime-prefabs.css", "runtime-tree.tsx",
];

const explorerFactory85a1421Sha256 = "96fc1250a1c7b4ef3f5094d954ad4f7d68f70bf6b277f71c6c8f28cb7057e586";
const explorerCss819534eSha256 = "befbc96783fd2cceff849d70815eafb53c13690a547eb9909640c1cc6f507880";

const gitWorkspace = "scm-workspace.tsx";
const gitFactory85a1421Sha256 = "4ea0cbac245e69d3905203269f8e6f8232bebbadc6b8b919b74c91a26c433857";
const digest = (text: string) => bytesToHex(sha256(Buffer.from(text)));

function explorerUpdates(saved: Record<string, string>, defaults: Record<string, string>) {
    const css = "explorer-tree.css";
    if (defaults[css] && digest(saved[css] ?? "") === explorerCss819534eSha256) return [css];
    if (!explorerHelpers.every(name => name in defaults)) return;
    if (digest(JSON.stringify(explorerHelpers.map(name => saved[name]))) !== explorerFactory85a1421Sha256) return;
    return defaults[gitWorkspace] && digest(saved[gitWorkspace] ?? "") === gitFactory85a1421Sha256
        ? [...explorerHelpers, gitWorkspace] : explorerHelpers;
}

export interface PrefabSnapshot {
    sources: Record<string, string>;
    compiled: Record<string, string>;
}

export interface PrefabStorage {
    read(): Promise<PrefabSnapshot | null>;
    write(snapshot: PrefabSnapshot): Promise<void>;
}

export class PrefabDevelopment {
    private snapshot: PrefabSnapshot | undefined;
    private pending: Promise<unknown> = Promise.resolve();

    private readonly defaults: Record<string, string>;
    private readonly storage: PrefabStorage;
    private readonly compile: (name: string, source: string) => string;

    constructor(defaults: Record<string, string>, storage: PrefabStorage,
        compile: (name: string, source: string) => string) {
        this.defaults = defaults; this.storage = storage; this.compile = compile;
    }

    async load() {
        const saved = await this.storage.read();
        const sources = { ...this.defaults, ...saved?.sources };
        try {
            const refresh = saved && explorerUpdates(saved.sources, this.defaults);
            if (refresh) for (const name of refresh) sources[name] = this.defaults[name];
            const compiled: Record<string, string> = refresh ? { ...saved.compiled } : {};
            for (const [name, source] of Object.entries(sources)) {
                if (refresh && !refresh.includes(name) && name in saved.sources) continue;
                compiled[name.replace(/\.tsx?$/, ".cjs")] = this.compile(name, source);
            }
            const next = { sources, compiled };
            if (!saved || refresh || Object.keys(sources).length !== Object.keys(saved.sources).length) await this.storage.write(next);
            this.snapshot = next;
        } catch (error) {
            if (!saved) throw error;
            this.snapshot = saved;
        }
    }

    files() {
        return Object.keys(this.current().sources).sort().map(source => ({ source,
            compiled: source.replace(/\.tsx?$/, ".cjs"),
        }));
    }

    source(name: string) { return this.current().sources[name]; }
    artifacts() { return this.current().compiled; }
    artifact(name: string) { return this.current().compiled[name]; }

    put(name: string, source: string): Promise<void> {
        const operation = this.pending.then(async () => {
            const sources = { ...this.current().sources, [name]: source };
            const artifact = name.replace(/\.tsx?$/, ".cjs");
            if (Object.keys(sources).some(other => other !== name && other.replace(/\.tsx?$/, ".cjs") === artifact)) {
                throw new Error("Prefab TS/TSX module names must be unique.");
            }
            const output = this.compile(name, source);
            const compiled = { ...this.current().compiled, [artifact]: output };
            const next = { sources, compiled };
            await this.storage.write(next);
            this.snapshot = next;
        });
        this.pending = operation.catch(() => {});
        return operation;
    }

    private current() {
        if (!this.snapshot) throw new Error("Prefab development is not loaded.");
        return this.snapshot;
    }
}
