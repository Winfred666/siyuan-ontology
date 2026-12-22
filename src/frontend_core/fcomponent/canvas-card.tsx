import { useCallback, useMemo, useRef, useState } from "react";
import { Minimize2 } from "lucide-react";
import { Handle, NodeResizer, Position, type Node, type NodeProps, type OnResize, type OnResizeEnd, type OnResizeStart } from "@xyflow/react";
import type { VaultNode, VaultNodeGeometry } from "../../contracts/vault-graph";
import { openuiIconView } from "./openui-library";
import { canOpenCardView, type PrefabActions, type PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { CanvasBody, useNodeVisible } from "./canvas-body";
import { FrameSummary } from "./frame-summary";
import type { OpenUIHost } from "./runtime-host";
import { CARD_MIN, FRAME_MIN } from "../fgeneral/flow";

export type CanvasCardNode = Node<{
    record: VaultNode;
    actions: PrefabActions;
    DocumentEditor: PrefabProps["DocumentEditor"];
    host: OpenUIHost;
    resize: (id: string, geometry: VaultNodeGeometry) => void;
    compactFrame: (id: string) => void;
    masked?: boolean;
    contentsVisible?: boolean;
    homeFrame?: string;
}, "canvas" | "frame">;

function CardHandles() {
    return Object.values(Position).flatMap(position => (["source", "target"] as const).map(type =>
        <Handle key={`${type}-${position}`} id={`${type}-${position}`} type={type} position={position}
            isConnectable={false} style={{ visibility: "hidden" }} />));
}

function FrameResizer({ id, resize }: { id: string; resize: CanvasCardNode["data"]["resize"] }) {
    const origin = useRef<VaultNodeGeometry | undefined>(undefined);
    const preview = useRef<HTMLDivElement>(null);
    const start = useCallback<OnResizeStart>((_, rect) => { origin.current = rect; }, []);
    const move = useCallback<OnResize>((_, rect) => {
        const initial = origin.current!;
        const outline = preview.current!;
        outline.hidden = false;
        Object.assign(outline.style, {
            left: `${rect.x - initial.x}px`, top: `${rect.y - initial.y}px`, width: `${rect.width}px`, height: `${rect.height}px`,
        });
    }, []);
    const end = useCallback<OnResizeEnd>((_, rect) => {
        preview.current!.hidden = true;
        if (rect.width !== origin.current?.width || rect.height !== origin.current?.height) resize(id, rect);
    }, [id, resize]);
    return <>
        <NodeResizer minWidth={FRAME_MIN.width} minHeight={FRAME_MIN.height} onResizeStart={start} onResize={move} onResizeEnd={end} />
        <div ref={preview} className="ontology-frame-preview" hidden />
    </>;
}

export function CanvasCard({ id, data: { record, actions, DocumentEditor, resize, compactFrame, host, masked = false, contentsVisible = false, homeFrame }, selected, dragging, type, width, height }: NodeProps<CanvasCardNode>) {
    const view = canOpenCardView(record);
    const documentCard = record.hasDocument !== false && !view;
    const detail = Math.max(0, Math.min(1, ((width ?? CARD_MIN.width) - (documentCard ? 160 : 120)) / 80,
        ((height ?? CARD_MIN.height) - (documentCard ? 100 : 60)) / 60));
    const compact = detail < 1;
    const visible = useNodeVisible(id);
    const iconView = useMemo(() => compact && visible && !masked ? openuiIconView(record, host) : undefined, [compact, visible, masked, record, host]);
    const [resizing, setResizing] = useState(false);
    const startResize = useCallback(() => setResizing(true), []);
    const endResize = useCallback<OnResizeEnd>((_, geometry) => {
        setResizing(false);
        resize(record.id, geometry);
    }, [record.id, resize]);
    return <div className={type === "frame" ? "ontology-canvas-frame" : "ontology-canvas-card"} inert={masked}
        data-canvas-masked={masked} data-frame-contents={type === "frame" ? contentsVisible : undefined} data-hovering={homeFrame === undefined ? undefined : true}
        data-linked-target={homeFrame === undefined ? undefined : record.id}>
        {type === "frame" ? selected && <FrameResizer id={id} resize={resize} /> :
            <NodeResizer minWidth={CARD_MIN.width} minHeight={CARD_MIN.height} isVisible={selected}
                onResizeStart={startResize} onResizeEnd={endResize} />}
        {type === "frame" && <button type="button" className="ontology-card-icon ontology-frame-compact nodrag nopan"
            title="Compact" aria-label="Compact" onClick={event => { event.stopPropagation(); compactFrame(id); }}>
            <Minimize2 aria-hidden="true" />
        </button>}
        <CardHandles />
        {type === "frame"
            ? contentsVisible ? <CardHeader node={record} mode="card" actions={actions} view={view} />
                : <FrameSummary id={id} label={record.label} width={width ?? FRAME_MIN.width} />
            : <>
                <div className="ontology-card-glyph" hidden={detail === 1} style={{ opacity: 1 - detail }}>
                    <CardHeader node={record} mode="card" actions={actions} compact view={view} homeFrame={homeFrame} iconView={iconView} />
                </div>
                <CanvasBody detail={detail} masked={masked} visible={visible} host={host} node={record} mode="card" actions={actions} homeFrame={homeFrame}
                    DocumentEditor={DocumentEditor} interactive={!masked && selected && !dragging && !resizing} />
            </>}
    </div>;
}
