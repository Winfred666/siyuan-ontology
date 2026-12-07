import type { Plugin } from "siyuan";
import { getDebounceMs, setDebounceMs } from "../../frontend_core/fgeneral/debounce";

const KEY = "save_debounce";

export function createDebounceSettings(plugin: Pick<Plugin, "loadData" | "saveData">) {
    let data: Record<string, unknown> = {};
    const loaded = plugin.loadData(KEY).then((raw: unknown) => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
        data = { ...raw };
        if (typeof data.delayMs === "number" && Number.isFinite(data.delayMs) && data.delayMs >= 0) setDebounceMs(data.delayMs);
    });
    return { loaded, read: getDebounceMs, async update(delayMs: number) {
        if (!Number.isFinite(delayMs) || delayMs < 0) throw new Error("Debounce delay must be a non-negative number.");
        await loaded;
        const next = { ...data, delayMs };
        const result: unknown = await plugin.saveData(KEY, next);
        if (result && typeof result === "object" && "code" in result && result.code !== 0) throw new Error("Could not save debounce setting.");
        data = next;
        setDebounceMs(delayMs);
    } };
}
