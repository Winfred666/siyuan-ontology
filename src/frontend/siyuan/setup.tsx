import { Dialog, showMessage, openTab, type Plugin } from "siyuan";
import { createRoot } from "react-dom/client";
import { SetupView, type SetupState } from "./setup-view";

const KEY = "setup";

export function createSetup(plugin: Pick<Plugin, "loadData" | "saveData" | "setting" | "app">) {
    let state: SetupState = { complete: false };
    let disposed = false;
    let dialog: Dialog | undefined;
    const loaded = plugin.loadData(KEY).then((raw: unknown) => {
        if (!raw || typeof raw !== "object") return;
        const value = raw as Partial<SetupState>;
        state = { complete: value.complete === true };
    }).catch(() => { if (!disposed) showMessage("Could not load Setup state. Reopen Setup from Settings to try again.", 5000, "error"); });
    const save = async (next: SetupState) => {
        if (disposed) throw new Error("Setup unloaded");
        const result: unknown = await plugin.saveData(KEY, next);
        if (result && typeof result === "object" && "code" in result && result.code !== 0) throw new Error("Could not save Setup state");
        state = next;
    };
    const open = async (firstRun = false) => {
        await loaded;
        if (disposed || dialog || (firstRun && state.complete)) return;
        const controller = new AbortController();
        const container = document.createElement("div");
        const root = createRoot(container);
        dialog = new Dialog({
            title: "Ontology Setup", hideCloseIcon: false, width: "min(740px, 94vw)", content: '<div data-ontology-setup></div>',
            destroyCallback() {
                controller.abort();
                root.unmount();
                container.remove();
                dialog = undefined;
            },
        });
        dialog.element.querySelector("[data-ontology-setup]")?.append(container);
        root.render(<SetupView signal={controller.signal} save={save} close={() => dialog?.destroy()}
            openStarter={id => { void openTab({ app: plugin.app, doc: { id } }); dialog?.destroy(); }} />);
    };
    plugin.setting.addItem({
        title: "Setup", description: "Set up your vault and agents, with optional frontend prefabs and /exec.", direction: "row",
        createActionElement() {
            const button = document.createElement("button");
            button.className = "b3-button b3-button--outline";
            button.textContent = "Open Setup";
            button.addEventListener("click", () => {
                if ("close" in plugin.setting && typeof plugin.setting.close === "function") plugin.setting.close();
                void open();
            });
            return button;
        },
    });
    return { open: () => open(), firstRun: () => open(true), dispose() { disposed = true; dialog?.destroy(); } };
}
