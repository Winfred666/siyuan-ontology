import { openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";
import type { VaultGeometry, VaultGraphPort } from "../../contracts/vault-graph";
import { copyNodeUri } from "./documents";
import { readVaultIndex } from "./vault-index";
import { createA2UIAuthoring } from "./a2ui-save";
import type { A2UIAuthoring } from "../../front/fcomponent/a2ui-draft";

const GEOMETRY_KEY = "graph_base";

function geometryOnly(value: unknown): VaultGeometry {
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(Object.entries(value).flatMap(([id, raw]: [string, unknown]) => {
        if (!raw || typeof raw !== "object") return [];
        const node = raw as Record<string, unknown>;
        const { x, y, width, height } = node;
        return typeof x === "number" && typeof y === "number" && typeof width === "number" && typeof height === "number" &&
            [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0
            ? [[id, { x, y, width, height }]] : [];
    }));
}

export function createVaultGraph(plugin: Plugin, openInTab: VaultGraphPort["openInTab"], isActive = () => true): VaultGraphPort & { a2ui: A2UIAuthoring } {
    const loaded = plugin.loadData(GEOMETRY_KEY).then((value: unknown) => geometryOnly(value));
    return {
        a2ui: createA2UIAuthoring(),
        async readGraph() {
            const [graph, geometry] = await Promise.all([readVaultIndex(), loaded]);
            return { ...graph, geometry };
        },
        async saveGeometry(updates) {
            const geometry = await loaded;
            Object.assign(geometry, geometryOnly(updates));
            const result: unknown = await plugin.saveData(GEOMETRY_KEY, { ...geometry });
            if (result && typeof result === "object" && "code" in result && result.code !== 0) {
                throw new Error("Could not save node geometry.");
            }
        },
        subscribe(listener) {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const refresh = () => {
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
