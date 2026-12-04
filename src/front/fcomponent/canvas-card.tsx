import { useCallback, useState, type ComponentType } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps, type OnResizeEnd } from "@xyflow/react";
import type { BuiltinPrefabMetadata, VaultNode, VaultNodeGeometry, WebViewProps } from "../../contracts/vault-graph";
import { Prefab, canOpenPrefabView, type PrefabActions } from "./prefab-registry";
import { CardHeader } from "./card-header";
import type { HostCapabilities } from "../../contracts/host-capabilities";

export type CanvasCardNode = Node<{
    record: VaultNode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    host: HostCapabilities;
    prefabs?: readonly BuiltinPrefabMetadata[];
    resize: (id: string, geometry: VaultNodeGeometry) => void;
}, "canvas" | "frame">;

function CardHandles() {
    return Object.values(Position).flatMap(position => (["source", "target"] as const).map(type =>
        <Handle key={`${type}-${position}`} id={`${type}-${position}`} type={type} position={position}
            isConnectable={false} style={{ visibility: "hidden" }} />));
}

export function CanvasCard({ data: { record, actions, WebPortal, resize, host, prefabs }, selected, dragging, type }: NodeProps<CanvasCardNode>) {
    const [resizing, setResizing] = useState(false);
    const startResize = useCallback(() => setResizing(true), []);
    const endResize = useCallback<OnResizeEnd>((_, geometry) => {
        setResizing(false);
        resize(record.id, geometry);
    }, [record.id, resize]);
    return <div className={type === "frame" ? "okf-canvas-frame" : "okf-canvas-card"}>
        <NodeResizer minWidth={160} minHeight={100} isVisible={selected}
            onResizeStart={startResize} onResizeEnd={endResize} />
        <CardHandles />
        {type === "frame"
            ? <CardHeader node={record} mode="card" actions={actions} view={canOpenPrefabView(record, prefabs)} />
            : <Prefab host={host} prefabs={prefabs} node={record} mode="card" actions={actions} WebPortal={WebPortal} interactive={selected && !dragging && !resizing} />}
    </div>;
}
