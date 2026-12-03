import { useEffect, useState, type ComponentType } from "react";
import type { VaultGraphPort, VaultNode, WebViewProps } from "../../contracts/vault-graph";
import { Prefab } from "../fcomponent/prefab-registry";
import type { PrefabBindings } from "../fcomponent/prefab-io";

export function CardTab({ nodeId, graph, WebPortal, prefabBindings }: {
    nodeId: string;
    graph: VaultGraphPort;
    prefabBindings?: PrefabBindings;
    WebPortal: ComponentType<WebViewProps>;
}) {
    const [node, setNode] = useState<VaultNode>();
    const [error, setError] = useState("");
    useEffect(() => {
        let active = true;
        let request = 0;
        const refresh = async () => {
            const latest = ++request;
            try {
                const next = (await graph.readGraph()).nodes.find(record => record.id === nodeId);
                if (!active || latest !== request) return;
                setNode(next);
                setError(next ? "" : "Node is no longer available.");
            } catch (error) {
                if (active && latest === request) setError(error instanceof Error ? error.message : String(error));
            }
        };
        const unsubscribe = graph.subscribe(() => { void refresh(); });
        void refresh();
        return () => { active = false; unsubscribe(); };
    }, [nodeId, graph]);

    if (error) return <div role="alert">{error}</div>;
    if (!node) return <div role="status">Loading card...</div>;
    return <div className="okf-card-view"><Prefab bindings={prefabBindings} node={node} mode="tab" actions={graph} WebPortal={WebPortal} interactive /></div>;
}
