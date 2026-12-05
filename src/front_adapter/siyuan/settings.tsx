import { Setting, showMessage } from "siyuan";
import type { createDebounceSettings } from "./debounce-settings";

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
    return setting;
}
