import { type Plugin, Setting, showMessage } from "siyuan";
import type { createDebounceSettings } from "./debounce-settings";
import { prefabModules } from "./prefabs";

export function createNativeSettings(debounce: ReturnType<typeof createDebounceSettings>) {
    const setting = new Setting({});
    setting.addItem({
        title: "Save debounce (ms)", description: "Shared delay for debounced saves. Default: 500 ms.", direction: "row",
        createActionElement() {
            const input = document.createElement("input");
            input.type = "number"; input.min = "0"; input.step = "1"; input.className = "b3-text-field";
            input.setAttribute("aria-label", "Save debounce (ms)");
            input.value = String(debounce.read()); input.disabled = true;
            void debounce.loaded.then(() => { input.value = String(debounce.read()); input.disabled = false; },
                reason => showMessage(String(reason), 5000, "error"));
            input.addEventListener("change", () => {
                if (!input.checkValidity()) return;
                void debounce.update(input.valueAsNumber).catch(reason => {
                    input.value = String(debounce.read()); showMessage(String(reason), 5000, "error");
                });
            });
            return input;
        },
    });
    setting.addItem({
        title: "Prefabs", description: "Accepted runtime prefab sources. GET to read, PUT to validate and save.", direction: "column",
        createActionElement() {
            const list = document.createElement("ul");
            list.className = "b3-typography";
            for (const [path, module] of Object.entries(prefabModules)) {
                const item = document.createElement("li");
                const link = document.createElement("a");
                link.textContent = module.default.name;
                link.href = `/plugin/private/ontology/prefabs/source/${path.slice(path.lastIndexOf("/") + 1)}`;
                link.target = "_blank"; link.rel = "noopener noreferrer";
                item.append(link); list.append(item);
            }
            return list;
        },
    });
    return setting;
}

export function addAgentLintSetting(plugin: Pick<Plugin, "setting" | "loadData" | "saveData">) {
    const key = "agent_lint";
    const title = "Agent block limit";
    plugin.setting.addItem({
        title, description: "Maximum visible characters per agent-written prose block. Default: 200.", direction: "row",
        createActionElement() {
            const input = document.createElement("input");
            input.type = "number"; input.min = "1"; input.step = "1"; input.required = true;
            input.className = "b3-text-field";
            input.setAttribute("aria-label", title);
            input.disabled = true;
            let data: Record<string, unknown> = {};
            let saved = 200;
            void plugin.loadData(key).then((raw: unknown) => {
                if (raw && typeof raw === "object" && !Array.isArray(raw)) data = { ...raw };
                const limit = data.maxTextChars;
                if (typeof limit === "number" && Number.isSafeInteger(limit) && limit > 0) saved = limit;
                input.value = String(saved);
                input.disabled = false;
            }, () => showMessage("Could not load the agent block limit.", 5000, "error"));
            input.addEventListener("change", async () => {
                const maxTextChars = input.valueAsNumber;
                if (!Number.isSafeInteger(maxTextChars) || maxTextChars < 1) {
                    input.value = String(saved);
                    showMessage("Enter a positive whole number.", 5000, "error");
                    return;
                }
                input.disabled = true;
                try {
                    const result: unknown = await plugin.saveData(key, { ...data, maxTextChars });
                    if (result && typeof result === "object" && "code" in result && result.code !== 0) throw new Error();
                    saved = maxTextChars;
                } catch {
                    input.value = String(saved);
                    showMessage("Could not save the agent block limit.", 5000, "error");
                } finally {
                    input.disabled = false;
                }
            });
            return input;
        },
    });
}
