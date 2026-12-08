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
        const sources = saved?.sources ?? this.defaults;
        try {
            const compiled = Object.fromEntries(Object.entries(sources)
                .map(([name, source]) => [name.replace(/\.tsx?$/, ".cjs"), this.compile(name, source)]));
            const next = { sources, compiled };
            if (saved && (Object.keys(compiled).length !== Object.keys(saved.compiled).length
                || Object.entries(compiled).some(([name, output]) => saved.compiled[name] !== output))) await this.storage.write(next);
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
