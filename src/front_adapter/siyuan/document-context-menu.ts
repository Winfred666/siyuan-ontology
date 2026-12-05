import * as native from "siyuan";

interface DocumentMenuOptions {
    position: { x: number; y: number };
    items: { notebookId: string; id: string }[];
}

export function createDocumentContextMenu(isActive = () => true) {
    let request = 0;
    return async (id: string, position: DocumentMenuOptions["position"]): Promise<void> => {
        const current = ++request;
        if (!isActive()) return;
        const sdk = native as typeof native & { openDocTreeMenu?: (options: DocumentMenuOptions) => Promise<boolean> };
        if (typeof sdk.openDocTreeMenu !== "function") {
            throw new Error("This SiYuan version does not expose the native document menu (openDocTreeMenu).");
        }
        const response = await fetch("/api/block/getBlockInfo", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
        });
        if (!isActive() || current !== request) return;
        if (!response.ok) throw new Error(`Could not locate document (HTTP ${response.status}).`);
        const result = await response.json() as { code: number; msg?: string; data?: { box?: string; rootID?: string } };
        if (!isActive() || current !== request) return;
        if (result.code !== 0 || !result.data?.box || result.data.rootID !== id) {
            throw new Error(result.msg || "Could not locate document.");
        }
        const opened = await sdk.openDocTreeMenu({ position, items: [{ notebookId: result.data.box, id }] });
        if (!opened && isActive() && current === request) throw new Error("The native document menu could not be opened.");
    };
}
