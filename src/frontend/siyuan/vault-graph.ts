import type { VaultGraphPort } from "../../frontend_core/fgeneral/canvas";
import { openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";

import { copyDocumentLinks } from "./document-links";
import { createCanvasCamera } from "./canvas-camera";
import { pluginBackend } from "./backend";
import { createGraphStore } from "../../backend_core/vault-graph";

export function createVaultGraph(plugin: Plugin, openInTab: VaultGraphPort["openInTab"], isActive = () => true): VaultGraphPort & ReturnType<typeof createCanvasCamera> {
    const backend = pluginBackend(plugin);
    const store = createGraphStore(backend.readVaultIndex, backend.saveGeometry);
    return {
        ...createCanvasCamera(plugin), ...store,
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
