import { useCallback, useState, type ComponentType } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps, type OnResizeEnd } from "@xyflow/react";
import type { VaultNode, VaultNodeGeometry, WebViewProps } from "../../contracts/vault-graph";
import { canOpenPrefabView, type PrefabActions, type PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { CanvasBody } from "./canvas-body";
import { FrameSummary } from "./frame-summary";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { CARD_MIN } from "../fgeneral/flow";

export type CanvasCardNode = Node<{
    record: VaultNode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    DocumentEditor: PrefabProps["DocumentEditor"];
    host: HostCapabilities;
    resize: (id: string, geometry: VaultNodeGeometry) => void;
    masked?: boolean;
    contentsVisible?: boolean;
    homeFrame?: string;
}, "canvas" | "frame">;

function CardHandles() {
    return Object.values(Position).flatMap(position => (["source", "target"] as const).map(type =>
        <Handle key={`${type}-${position}`} id={`${type}-${position}`} type={type} position={position}
            isConnectable={false} style={{ visibility: "hidden" }} />));
}

export function isCompactCard(record: VaultNode, type?: string, width = CARD_MIN.width, height = CARD_MIN.height) {
    const documentCard = type !== "frame" && record.hasDocument !== false && !canOpenPrefabView(record);
    return width < (documentCard ? 240 : 200) || height < (documentCard ? 160 : 120);
}

export function CanvasCard({ id, data: { record, actions, WebPortal, DocumentEditor, resize, host, masked = false, contentsVisible = false, homeFrame }, selected, dragging, type, width, height }: NodeProps<CanvasCardNode>) {
    const view = canOpenPrefabView(record);
    const compact = isCompactCard(record, type, width, height);
    const iconOnly = compact;
    const [resizing, setResizing] = useState(false);
    const startResize = useCallback(() => setResizing(true), []);
    const endResize = useCallback<OnResizeEnd>((_, geometry) => {
        setResizing(false);
        resize(record.id, geometry);
    }, [record.id, resize]);
    return <div className={type === "frame" ? "okf-canvas-frame" : "okf-canvas-card"} inert={masked}
        data-compact={compact || undefined} style={compact && type !== "frame" ? CARD_MIN : undefined}
        data-canvas-masked={masked} data-frame-contents={type === "frame" ? contentsVisible : undefined} data-hovering={homeFrame === undefined ? undefined : true}
        data-linked-target={homeFrame === undefined ? undefined : record.id}>
        {type !== "frame" && <NodeResizer minWidth={CARD_MIN.width} minHeight={CARD_MIN.height} isVisible={selected}
            onResizeStart={startResize} onResizeEnd={endResize} />}
        <CardHandles />
        {type === "frame"
            ? contentsVisible ? <CardHeader node={record} mode="card" actions={actions} compact={compact} view={view} />
                : <FrameSummary id={id} label={record.label} width={width ?? 320} />
            : <>
                {iconOnly && <CardHeader node={record} mode="card" actions={actions} compact view={view} homeFrame={homeFrame} />}
                <CanvasBody iconOnly={iconOnly} masked={masked} host={host} node={record} mode="card" actions={actions} homeFrame={homeFrame}
                    WebPortal={WebPortal} DocumentEditor={DocumentEditor} interactive={!compact && !masked && selected && !dragging && !resizing} />
            </>}
    </div>;
}
