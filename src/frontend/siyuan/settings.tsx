import { Setting, showMessage } from "siyuan";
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
        title: "Prefabs", description: "Read-only source links at this build's revision on GitHub, not hosted by SiYuan.", direction: "column",
        createActionElement() {
            const list = document.createElement("ul");
            list.className = "b3-typography";
            for (const [path, module] of Object.entries(prefabModules)) {
                const item = document.createElement("li");
                const link = document.createElement("a");
                link.textContent = module.default.name;
                link.href = `https://github.com/Winfred666/siyuan-ontology/blob/${import.meta.env.VITE_SOURCE_REVISION}/${path.replace("../../", "src/")}`;
                link.target = "_blank"; link.rel = "noopener noreferrer";
                item.append(link); list.append(item);
            }
            return list;
        },
    });
    return setting;
}
