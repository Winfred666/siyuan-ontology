import { useCallback, useState, type ComponentType } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps, type OnResizeEnd } from "@xyflow/react";
import type { BuiltinPrefabMetadata, VaultNode, VaultNodeGeometry, WebViewProps } from "../../contracts/vault-graph";
import { canOpenPrefabView, type PrefabActions, type PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { CanvasBody } from "./canvas-body";
import { FrameSummary } from "./frame-summary";
import type { HostCapabilities } from "../../contracts/host-capabilities";

export type CanvasCardNode = Node<{
    record: VaultNode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    DocumentEditor: PrefabProps["DocumentEditor"];
    host: HostCapabilities;
    prefabs?: readonly BuiltinPrefabMetadata[];
    resize: (id: string, geometry: VaultNodeGeometry) => void;
    masked?: boolean;
    contentsVisible?: boolean;
}, "canvas" | "frame">;

function CardHandles() {
    return Object.values(Position).flatMap(position => (["source", "target"] as const).map(type =>
        <Handle key={`${type}-${position}`} id={`${type}-${position}`} type={type} position={position}
            isConnectable={false} style={{ visibility: "hidden" }} />));
}

export function CanvasCard({ id, data: { record, actions, WebPortal, DocumentEditor, resize, host, prefabs, masked = false, contentsVisible = false }, selected, dragging, type, width, height }: NodeProps<CanvasCardNode>) {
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
    return <div className={type === "frame" ? "okf-canvas-frame" : "okf-canvas-card"} inert={masked}
        data-canvas-masked={masked} data-frame-contents={type === "frame" ? contentsVisible : undefined}>
        {type !== "frame" && <NodeResizer minWidth={160} minHeight={100} isVisible={selected}
            onResizeStart={startResize} onResizeEnd={endResize} />}
        <CardHandles />
        {type === "frame"
            ? contentsVisible ? <CardHeader node={record} mode="card" actions={actions} compact={compact} view={view} />
                : <FrameSummary id={id} label={record.label} width={width ?? 320} />
            : <>
                {iconOnly && <CardHeader node={record} mode="card" actions={actions} compact view={view} />}
                <CanvasBody iconOnly={iconOnly} masked={masked} host={host} prefabs={prefabs} node={record} mode="card" actions={actions}
                    WebPortal={WebPortal} DocumentEditor={DocumentEditor} interactive={!compact && !masked && selected && !dragging && !resizing} />
            </>}
    </div>;
}
