import { Dialog, showMessage, type Plugin } from "siyuan";
import { createRoot } from "react-dom/client";
import { SetupView, type SetupState } from "./setup-view";

const KEY = "setup";

export function createSetup(plugin: Pick<Plugin, "loadData" | "saveData" | "setting">) {
    let state: SetupState = { seen: false, cli: true, exec: false };
    let disposed = false;
    let dialog: Dialog | undefined;
    let pendingSave = Promise.resolve();
    const loaded = plugin.loadData(KEY).then((raw: unknown) => {
        if (!raw || typeof raw !== "object") return;
        const value = raw as Partial<SetupState>;
        state = { seen: value.seen === true, cli: value.cli !== false, exec: value.exec === true };
    }).catch(() => { if (!disposed) showMessage("Could not load Setup state. Reopen Setup from Settings to try again.", 5000, "error"); });
    const save = (next: SetupState) => {
        if (disposed) return Promise.reject(new Error("Setup unloaded"));
        state = next;
        pendingSave = pendingSave.catch(() => {}).then(async () => {
            if (disposed) return;
            const result: unknown = await plugin.saveData(KEY, next);
            if (result && typeof result === "object" && "code" in result && result.code !== 0) throw new Error("Could not save Setup state");
        });
        return pendingSave;
    };
    const open = async (firstRun = false) => {
        await loaded;
        if (disposed || dialog || (firstRun && state.seen)) return;
        const controller = new AbortController();
        const container = document.createElement("div");
        const root = createRoot(container);
        dialog = new Dialog({
            title: "Ontology Setup", width: "560px", content: '<div data-ontology-setup></div>',
            destroyCallback() {
                controller.abort();
                root.unmount();
                container.remove();
                dialog = undefined;
            },
        });
        dialog.element.querySelector("[data-ontology-setup]")?.append(container);
        root.render(<SetupView state={state} signal={controller.signal} save={save} close={() => dialog?.destroy()} />);
        void save({ ...state, seen: true }).catch(() => {
            if (!controller.signal.aborted) showMessage("Could not save Setup state. Setup may reopen next launch.", 5000, "error");
        });
    };
    plugin.setting.addItem({
        title: "Setup", description: "Set up your vault, CLI connection and optional /exec engine.", direction: "row",
        createActionElement() {
            const button = document.createElement("button");
            button.className = "b3-button b3-button--outline";
            button.textContent = "Open Setup";
            button.addEventListener("click", () => void open());
            return button;
        },
    });
    return { open: () => open(), firstRun: () => open(true), dispose() { disposed = true; dialog?.destroy(); } };
}
