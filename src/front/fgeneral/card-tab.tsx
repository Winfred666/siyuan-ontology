import { useEffect, useState, type ComponentType } from "react";
import type { BuiltinPrefabMetadata, VaultGraphPort, VaultNode, WebViewProps } from "../../contracts/vault-graph";
import { Prefab, type PrefabProps } from "../fcomponent/prefab-registry";
import type { HostProps } from "../../contracts/host-capabilities";

export function CardTab({ nodeId, graph, WebPortal, DocumentEditor, host, prefabs }: HostProps & {
    nodeId: string;
    graph: VaultGraphPort;
    prefabs?: readonly BuiltinPrefabMetadata[];
    WebPortal: ComponentType<WebViewProps>;
    DocumentEditor: PrefabProps["DocumentEditor"];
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
    return <div className="okf-card-view"><Prefab host={host} prefabs={prefabs} node={node} mode="tab" actions={graph} WebPortal={WebPortal} DocumentEditor={DocumentEditor} interactive /></div>;
}
