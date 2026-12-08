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
    private readonly compile: (sources: Record<string, string>) => Record<string, string>;

    constructor(defaults: Record<string, string>, storage: PrefabStorage,
        compile: (sources: Record<string, string>) => Record<string, string>) {
        this.defaults = defaults; this.storage = storage; this.compile = compile;
    }

    async load() {
        this.snapshot = await this.storage.read() ?? { sources: this.defaults, compiled: this.compile(this.defaults) };
    }

    files() {
        return Object.keys(this.current().sources).sort().map(source => ({ source,
            compiled: /^[A-Z]/.test(source) ? source.replace(/\.tsx?$/, ".cjs") : null,
        }));
    }

    source(name: string) { return this.current().sources[name]; }
    artifact(name: string) { return this.current().compiled[name]; }

    put(name: string, source: string): Promise<void> {
        const operation = this.pending.then(async () => {
            const sources = { ...this.current().sources, [name]: source };
            const next = { sources, compiled: this.compile(sources) };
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
