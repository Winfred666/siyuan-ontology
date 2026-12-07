import type { WebViewProps } from "./prefab-registry";
import { useCallback, useContext, useMemo, useState, type ComponentType } from "react";
import { Handle, NodeResizer, Position, useReactFlow, type Node, type NodeProps, type OnResizeEnd } from "@xyflow/react";
import type { VaultNode, VaultNodeGeometry } from "../../contracts/vault-graph";
import { canOpenPrefabView, prefabIconView, type PrefabActions, type PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { CanvasBody, useNodeVisible } from "./canvas-body";
import { FrameSummary } from "./frame-summary";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { CARD_MIN } from "../fgeneral/flow";
import { DocumentLinkDrag, documentDragIds } from "./document-link-drag";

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

export function CanvasCard({ id, data: { record, actions, WebPortal, DocumentEditor, resize, host, masked = false, contentsVisible = false, homeFrame }, selected, dragging, type, width, height }: NodeProps<CanvasCardNode>) {
    const writeDrag = useContext(DocumentLinkDrag);
    const { getNodes } = useReactFlow<CanvasCardNode>();
    const dragSelection = (ids: readonly string[], transfer: DataTransfer) => {
        if (ids[0]) writeDrag?.(documentDragIds(getNodes(), ids[0]), transfer);
    };
    const view = canOpenPrefabView(record);
    const documentCard = record.hasDocument !== false && !view;
    const detail = Math.max(0, Math.min(1, ((width ?? CARD_MIN.width) - (documentCard ? 160 : 120)) / 80,
        ((height ?? CARD_MIN.height) - (documentCard ? 100 : 60)) / 60));
    const compact = detail < 1;
    const visible = useNodeVisible(id);
    const iconView = useMemo(() => compact && visible && !masked ? prefabIconView(record, host) : undefined, [compact, visible, masked, record, host]);
    const [resizing, setResizing] = useState(false);
    const startResize = useCallback(() => setResizing(true), []);
    const endResize = useCallback<OnResizeEnd>((_, geometry) => {
        setResizing(false);
        resize(record.id, geometry);
    }, [record.id, resize]);
    return <DocumentLinkDrag value={writeDrag ? dragSelection : undefined}><div className={type === "frame" ? "okf-canvas-frame" : "okf-canvas-card"} inert={masked}
        data-canvas-masked={masked} data-frame-contents={type === "frame" ? contentsVisible : undefined} data-hovering={homeFrame === undefined ? undefined : true}
        data-linked-target={homeFrame === undefined ? undefined : record.id}>
        {type !== "frame" && <NodeResizer minWidth={CARD_MIN.width} minHeight={CARD_MIN.height} isVisible={selected}
            onResizeStart={startResize} onResizeEnd={endResize} />}
        <CardHandles />
        {type === "frame"
            ? contentsVisible ? <CardHeader node={record} mode="card" actions={actions} compact={(width ?? CARD_MIN.width) < 200 || (height ?? CARD_MIN.height) < 120} view={view} />
                : <FrameSummary id={id} label={record.label} width={width ?? 320} />
            : <>
                <div className="okf-card-glyph" hidden={detail === 1} style={{ opacity: 1 - detail }}>
                    <CardHeader node={record} mode="card" actions={actions} compact view={view} homeFrame={homeFrame} iconView={iconView} />
                </div>
                <CanvasBody detail={detail} masked={masked} visible={visible} host={host} node={record} mode="card" actions={actions} homeFrame={homeFrame}
                    WebPortal={WebPortal} DocumentEditor={DocumentEditor} interactive={!masked && selected && !dragging && !resizing} />
            </>}
    </div></DocumentLinkDrag>;
}
