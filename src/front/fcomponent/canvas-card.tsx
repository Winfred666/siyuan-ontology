import { useCallback, useState, type ComponentType } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps, type OnResizeEnd } from "@xyflow/react";
import type { BuiltinPrefabMetadata, VaultNode, VaultNodeGeometry, WebViewProps } from "../../contracts/vault-graph";
import { Prefab, canOpenPrefabView, type PrefabActions, type PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import type { HostCapabilities } from "../../contracts/host-capabilities";

export type CanvasCardNode = Node<{
    record: VaultNode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    DocumentEditor: PrefabProps["DocumentEditor"];
    host: HostCapabilities;
    prefabs?: readonly BuiltinPrefabMetadata[];
    resize: (id: string, geometry: VaultNodeGeometry) => void;
}, "canvas" | "frame">;

function CardHandles() {
    return Object.values(Position).flatMap(position => (["source", "target"] as const).map(type =>
        <Handle key={`${type}-${position}`} id={`${type}-${position}`} type={type} position={position}
            isConnectable={false} style={{ visibility: "hidden" }} />));
}

export function CanvasCard({ data: { record, actions, WebPortal, DocumentEditor, resize, host, prefabs }, selected, dragging, type, width, height }: NodeProps<CanvasCardNode>) {
    const view = canOpenPrefabView(record, prefabs);
    const documentCard = type !== "frame" && record.hasDocument !== false && !view;
    const compact = (width ?? 280) < (documentCard ? 240 : 200) || (height ?? 160) < (documentCard ? 160 : 120);
    const iconOnly = compact && !(view && record.nodeType === "fleet_stats");
    const [resizing, setResizing] = useState(false);
    const startResize = useCallback(() => setResizing(true), []);
    const endResize = useCallback<OnResizeEnd>((_, geometry) => {
        setResizing(false);
        resize(record.id, geometry);
    }, [record.id, resize]);
    return <div className={type === "frame" ? "okf-canvas-frame" : "okf-canvas-card"}>
        {type !== "frame" && <NodeResizer minWidth={160} minHeight={100} isVisible={selected}
            onResizeStart={startResize} onResizeEnd={endResize} />}
        <CardHandles />
        {type === "frame"
            ? <CardHeader node={record} mode="card" actions={actions} compact={compact} view={view} />
            : <>
                {iconOnly && <CardHeader node={record} mode="card" actions={actions} compact view={view} />}
                <div className="okf-card-content" hidden={iconOnly}><Prefab host={host} prefabs={prefabs} node={record} mode="card" actions={actions}
                    WebPortal={WebPortal} DocumentEditor={DocumentEditor} interactive={!compact && selected && !dragging && !resizing} /></div>
            </>}
    </div>;
}
