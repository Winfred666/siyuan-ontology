import { openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";
import type { VaultGeometry, VaultGraphPort } from "../../contracts/vault-graph";
import { copyNodeUri } from "./documents";
import { createCanvasCamera } from "./canvas-camera";
import { readVaultIndex } from "./vault-index";
import { attributes, validGeometry } from "./node-type";

export function createVaultGraph(plugin: Plugin, openInTab: VaultGraphPort["openInTab"], isActive = () => true): VaultGraphPort & ReturnType<typeof createCanvasCamera> {
    const geometry: VaultGeometry = {};
    let index: ReturnType<typeof readVaultIndex> | undefined;
    let writes = Promise.resolve();
    return {
        ...createCanvasCamera(plugin),
        async readGraph() {
            const graph = await (index ??= readVaultIndex());
            return { ...graph, geometry: { ...graph.geometry, ...geometry } };
        },
        saveGeometry(updates) {
            Object.assign(geometry, Object.fromEntries(Object.entries(updates).filter(([, value]) => validGeometry(value))));
            const saved = writes.then(async () => {
                const graph = await (index ??= readVaultIndex());
                for (const [id, next] of Object.entries({ ...geometry })) {
                    if (!next) continue;
                    const current = graph.geometry[id];
                    if (!current || current.x !== next.x || current.y !== next.y || current.width !== next.width || current.height !== next.height) {
                        await attributes("setBlockAttrs", {
                            id, attrs: { "custom-canvas": `${next.x},${next.y},${next.width},${next.height}` },
                        });
                        graph.geometry[id] = next;
                    }
                    if (geometry[id] === next) delete geometry[id];
                }
            });
            writes = saved.catch(() => {});
            return saved;
        },
        subscribe(listener) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const refresh = () => {
                index = undefined;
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
        copyNodeUri,
    };
}
