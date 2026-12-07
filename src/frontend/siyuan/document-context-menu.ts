import type { PluginBackend } from "../../backend/siyuan/backend";
import * as native from "siyuan";

interface DocumentMenuOptions {
    position: { x: number; y: number };
    items: { notebookId: string; id: string }[];
}

export function createDocumentContextMenu(backend: Pick<PluginBackend, "locateDocument">, isActive = () => true) {
    let request = 0;
    return async (id: string, position: DocumentMenuOptions["position"]): Promise<void> => {
        const current = ++request;
        if (!isActive()) return;
        const sdk = native as typeof native & { openDocTreeMenu?: (options: DocumentMenuOptions) => Promise<boolean> };
        if (typeof sdk.openDocTreeMenu !== "function") {
            throw new Error("This SiYuan version does not expose the native document menu (openDocTreeMenu).");
        }
        const result = await backend.locateDocument(id);
        if (!isActive() || current !== request) return;
        if (!result.box || result.rootID !== id) throw new Error("Could not locate document.");
        const opened = await sdk.openDocTreeMenu({ position, items: [{ notebookId: result.box, id }] });
        if (!opened && isActive() && current === request) throw new Error("The native document menu could not be opened.");
    };
}
