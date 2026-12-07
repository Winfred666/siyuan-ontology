import { Setting, showMessage } from "siyuan";
import type { createNativePrefabs } from "./prefabs";
import type { createDebounceSettings } from "./debounce-settings";

export function createNativeSettings(debounce: ReturnType<typeof createDebounceSettings>, prefabs: ReturnType<typeof createNativePrefabs>) {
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
        title: "Prefabs", description: "Enable components and actions in the stored OpenUI library.", direction: "column",
        createActionElement() {
            const list = document.createElement("div");
            const render = () => {
                list.replaceChildren();
                for (const entry of prefabs.read().prefabs) {
                    const label = document.createElement("label");
                    label.className = "fn__flex";
                    const input = document.createElement("input");
                    input.type = "checkbox"; input.checked = entry.enabled;
                    input.setAttribute("aria-label", entry.label);
                    input.addEventListener("change", () => {
                        for (const control of list.querySelectorAll("input, button")) (control as HTMLInputElement).disabled = true;
                        void prefabs.update(entry.id, input.checked).then(render, reason => {
                            render(); showMessage(String(reason), 5000, "error");
                        });
                    });
                    label.append(input, document.createTextNode(entry.label)); list.append(label);
                }
                const reload = document.createElement("button");
                reload.className = "b3-button b3-button--outline"; reload.textContent = "Reload prefabs";
                reload.addEventListener("click", () => {
                    for (const control of list.querySelectorAll("input, button")) (control as HTMLInputElement).disabled = true;
                    void prefabs.reload().then(render, reason => {
                        render(); showMessage(String(reason), 5000, "error");
                    });
                });
                list.append(reload);
            };
            void prefabs.loaded.then(render, reason => { list.textContent = String(reason); });
            return list;
        },
    });
    return setting;
}
