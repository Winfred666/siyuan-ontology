import type { VaultGraphPort } from "../../frontend_core/fgeneral/canvas";
import { fetchSyncPost, openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";

import { copyDocumentLinks } from "./document-links";
import { createCanvasCamera } from "./canvas-camera";
import { pluginBackend } from "./backend";
import { createGraphStore } from "../../backend_core/vault-graph";

export function createVaultGraph(plugin: Plugin, openInTab: VaultGraphPort["openInTab"], isActive = () => true): VaultGraphPort & ReturnType<typeof createCanvasCamera> {
    const backend = pluginBackend(plugin);
    const store = createGraphStore(backend.readVaultIndex, backend.saveGeometry);
    return {
        ...createCanvasCamera(plugin), ...store,
        async moveDocuments(moves) {
            try {
                const batches = new Map<string, string[]>();
                for (const [id, parentId] of moves) {
                    const toID = parentId ?? (await backend.locateDocument(id)).box;
                    if (!toID) throw new Error("Could not locate document notebook.");
                    const ids = batches.get(toID) ?? [];
                    ids.push(id);
                    batches.set(toID, ids);
                }
                for (const [toID, fromIDs] of batches) {
                    const result = await fetchSyncPost("/api/filetree/moveDocsByID", { fromIDs, toID });
                    if (result.code !== 0) throw new Error(result.msg || "Could not move document.");
                }
                const flushed = await fetchSyncPost("/api/sqlite/flushTransaction", {});
                if (flushed.code !== 0) throw new Error(flushed.msg || "Could not refresh document tree.");
            } finally {
                store.invalidate();
            }
        },
        subscribe(listener) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const refresh = () => {
                store.invalidate();
                clearTimeout(timer);
                timer = setTimeout(listener, 100);
            };
            const changed = ({ detail }: CustomEvent<IEventBusMap["ws-main"]>) => {
                if (/transaction|doc|notebook|sync|databaseIndexCommit/i.test(detail.cmd ?? "")) refresh();
            };
            plugin.eventBus.on("ws-main", changed);
            plugin.eventBus.on("sync-end", refresh);
            plugin.eventBus.on("opened-notebook", refresh);
            return () => {
                clearTimeout(timer);
                plugin.eventBus.off("ws-main", changed);
                plugin.eventBus.off("sync-end", refresh);
                plugin.eventBus.off("opened-notebook", refresh);
            };
        },
        openNode(id) {
            if (!isActive()) return;
            void openTab({ app: plugin.app, doc: { id } })
                .catch(() => { if (isActive()) showMessage("Could not open document.", 5000, "error"); });
        },
        openInTab,
        copyNodeUri: ids => copyDocumentLinks(store.readGraph, ids),
    };
}
