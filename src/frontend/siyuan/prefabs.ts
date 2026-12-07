import { showMessage } from "siyuan";
import type { Plugin } from "siyuan";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { z } from "zod/v4";
import { loadPrefabModule, type PrefabModule } from "./prefab-module";
import { createPrefabLibraries, setPrefabLibraries } from "../../frontend_core/fcomponent/prefab-library";

const entrySchema = z.object({
    id: z.string().min(1).refine(id => !["document", "stack"].includes(id.toLowerCase())),
    label: z.string(), module: z.string().regex(/^prefabs\/[\w.-]+\.cjs$/), enabled: z.boolean(),
}).passthrough();
const catalogSchema = z.object({ root: z.string().default("Stack"), prefabs: z.array(entrySchema) }).passthrough();
const bundled = ["Text", "Input", "WebView", "Button", "FileExplorer", "Git", "FleetStats", "Exec"];

export function createNativePrefabs(plugin: Pick<Plugin, "loadData" | "saveData"> & { name: string }) {
    let execution: HostCapabilities["exec"] | undefined;
    let catalog: z.infer<typeof catalogSchema> = { root: "Stack", prefabs: [] };
    const save = async (key: string, value: unknown) => {
        const result: unknown = await plugin.saveData(key, value);
        if (result && typeof result === "object" && "code" in result && result.code !== 0) throw new Error(`Could not save ${key}.`);
    };
    async function reload() {
        const raw: unknown = await plugin.loadData("catalog.json");
        const initial = raw === "" || raw == null;
        const next: z.infer<typeof catalogSchema> = initial ? { root: "Stack", prefabs: bundled.map(id => ({ id, label: id, module: `prefabs/${id}.cjs`, enabled: true })) }
            : catalogSchema.parse(typeof raw === "string" ? JSON.parse(raw) : raw);
        const modules: PrefabModule[] = [];
        for (const entry of next.prefabs) {
            let source: unknown = await plugin.loadData(entry.module);
            if ((source === "" || source == null) && initial && bundled.includes(entry.id)) {
                const response = await fetch(`/plugins/${encodeURIComponent(plugin.name)}/${entry.module}`, { cache: "no-store" });
                if (!response.ok) throw new Error(`Could not load bundled prefab ${entry.id}.`);
                source = await response.text();
                await save(entry.module, source);
            }
            if (entry.enabled) {
                if (typeof source !== "string" || !source) throw new Error(`Missing prefab module: ${entry.module}`);
                modules.push(loadPrefabModule(source));
            }
        }
        const definitions = modules.map(module => module.default);
        const libraries = createPrefabLibraries({
            root: next.root,
            components: definitions.filter(definition => "component" in definition),
            actions: definitions.filter(definition => "params" in definition),
        }, modules.filter(module => module.compact).map(module => module.default).filter(definition => "component" in definition));
        libraries.css = modules.map(module => module.css ?? "").join("\n");
        libraries.onAction = async event => {
            try { await Promise.all(modules.map(module => module.onAction?.(event))); }
            catch (error) { showMessage(String(error), 5000, "error"); }
        };
        const updated = { ...next, schema: libraries.library.toJSONSchema() };
        if (JSON.stringify(next.schema) !== JSON.stringify(updated.schema)) await save("catalog.json", updated);
        catalog = updated;
        execution = (modules.find(module => module.default.name === "Exec") as (PrefabModule & { exec?: HostCapabilities["exec"] }) | undefined)?.exec;
        setPrefabLibraries(libraries);
    }
    const loaded = reload();
    return { loaded, reload, async exec(action: Parameters<HostCapabilities["exec"]>[0]) {
        if (!execution) throw new Error("Action is not installed: Exec");
        return execution(action);
    }, read: () => catalog,
        async update(id: string, enabled: boolean) {
            await loaded;
            const next = catalogSchema.parse(await plugin.loadData("catalog.json"));
            const entry = next.prefabs.find(entry => entry.id === id);
            if (!entry) throw new Error(`Unknown prefab: ${id}`);
            entry.enabled = enabled;
            await save("catalog.json", next);
            await reload();
        },
    };
}
