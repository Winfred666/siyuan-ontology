import { useEffect } from "react";
import { ReactFlow, ReactFlowProvider, ViewportPortal, getStraightPath, useInternalNode, useNodesState, useReactFlow, useShallow, useViewportStore, type Edge, type NodeTypes, type Viewport } from "@xyflow/react";
import type { CanvasCardNode } from "./canvas-card";
import { CANVAS_INTERACTION, CARD_MIN, CELL } from "../fgeneral/flow";
import { linkedTargets } from "../fgeneral/linked-targets";
import { CanvasDragProvider } from "../fgeneral/canvas-drag";
import { useDocumentDragExport } from "./document-link-drag";

export function LinkedTargetOverlays({ activeId, nodes, edges, nodeTypes }: { activeId?: string; nodes: CanvasCardNode[]; edges: Edge[]; nodeTypes: NodeTypes }) {
    const active = useInternalNode<CanvasCardNode>(activeId ?? "");
    const viewport = useViewportStore(useShallow(state => ({ width: state.width, height: state.height, transform: state.transform })));
    const targets = linkedTargets(nodes, edges, activeId);
    if (!active || !targets.length) return null;
    const [x, y, zoom] = viewport.transform;
    const width = active.width ?? CARD_MIN.width, height = active.height ?? CARD_MIN.height;
    const cx = active.internals.positionAbsolute.x + width / 2, cy = active.internals.positionAbsolute.y + height / 2;
    const limit = Math.max(CARD_MIN.width, (Math.min(viewport.width, viewport.height) / 2 - 8) / zoom - CARD_MIN.width / 2);
    let radius = Math.min(Math.max(width, height) / 2 + CARD_MIN.width / 2 + 4 * CELL, limit);
    const corner = Math.hypot(width, height) / 2;
    if (active.type === "frame" && Math.abs(radius - corner) < CARD_MIN.width)
        radius = corner + CARD_MIN.width <= limit ? corner + CARD_MIN.width : corner - CARD_MIN.width;
    const initial = targets.map((target, index): CanvasCardNode => {
        const angle = Math.PI / 4 + index * 2 * Math.PI / targets.length;
        return { id: target.id, type: "canvas", className: "ontology-linked-neighbor", ...CARD_MIN,
            position: { x: cx + Math.cos(angle) * radius - CARD_MIN.width / 2, y: cy + Math.sin(angle) * radius - CARD_MIN.height / 2 },
            data: { ...target.data, masked: false, homeFrame: nodes.find(node => node.id === target.parentId)?.data.record.label ?? "Canvas", resize() {} } };
    });
    return <PreviewGraph initial={initial} activeId={activeId} center={{ x: cx, y: cy }} nodeTypes={nodeTypes} viewport={{ x, y, zoom }} />;
}

function PreviewGraph({ initial, activeId, center, nodeTypes, viewport }: {
    initial: CanvasCardNode[]; activeId?: string; center: { x: number; y: number }; nodeTypes: NodeTypes; viewport: Viewport;
}) {
    const [nodes, setNodes, onNodesChange] = useNodesState(initial);
    const flow = useReactFlow();
    const transfer = useDocumentDragExport();
    useEffect(() => setNodes(previous => initial.map(node => ({ ...node, ...previous.find(old => old.id === node.id), data: node.data }))), [initial, setNodes]);
    return <>
        <ViewportPortal><svg className="ontology-linked-connections" aria-hidden="true">
            {nodes.map(node => <path key={node.id} data-linked-connection={node.id} d={getStraightPath({
                sourceX: center.x, sourceY: center.y,
                targetX: node.position.x + (node.width ?? CARD_MIN.width) / 2,
                targetY: node.position.y + (node.height ?? CARD_MIN.height) / 2,
            })[0]} />)}
        </svg></ViewportPortal>
        <div className="ontology-linked-overlay" data-linked-source={activeId}>
            <ReactFlowProvider><CanvasDragProvider<CanvasCardNode> transfer={transfer}><ReactFlow onlyRenderVisibleElements nodes={nodes} nodeTypes={nodeTypes} onNodesChange={onNodesChange}
                {...CANVAS_INTERACTION} viewport={viewport} minZoom={0.01} maxZoom={2} style={{ background: "transparent" }}
                onMove={(_, next) => {
                    if (next.x !== viewport.x || next.y !== viewport.y || next.zoom !== viewport.zoom) void flow.setViewport(next);
                }} proOptions={{ hideAttribution: true }} /></CanvasDragProvider></ReactFlowProvider>
        </div>
    </>;
}
