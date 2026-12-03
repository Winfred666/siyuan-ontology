import { useEffect, useRef, useState } from "react";
import {
    Background, BackgroundVariant, Controls,
    ReactFlow, ReactFlowProvider, SelectionMode, type OnNodesChange,
} from "@xyflow/react";
import type { VaultGraphPort } from "../../contracts/vault-graph";
import { nodeGeometry, projectGraph, type CanvasFlowNode } from "./flow";
import { CanvasMiniMap } from "../fcomponent/canvas-minimap";
import { FloatingEdge } from "../fcomponent/floating-edge";
import { CanvasCard } from "../fcomponent/canvas-card";
import "../design_token/canvas.scss";

const nodeTypes = { canvas: CanvasCard };
const edgeTypes = { floating: FloatingEdge };
const CELL = 20;

export interface CanvasProps {
    graph: VaultGraphPort;
}

export function Canvas(props: CanvasProps) {
    return <ReactFlowProvider><CanvasSurface {...props} /></ReactFlowProvider>;
}

function CanvasSurface({ graph }: CanvasProps) {
    const [nodes, setNodes] = useState<CanvasFlowNode[]>([]);
    const [edges, setEdges] = useState<ReturnType<typeof projectGraph>["edges"]>([]);
    const [error, setError] = useState("");
    const canvasRef = useRef<HTMLDivElement>(null);
    const currentNodes = useRef(nodes);
    const writes = useRef(Promise.resolve());

    useEffect(() => {
        let active = true;
        let request = 0;
        const refresh = async () => {
            const latest = ++request;
            try {
                const projection = projectGraph(await graph.readGraph(), id => graph.copyNodeUri(id));
                if (!active || latest !== request) return;
                currentNodes.current = projection.nodes;
                setNodes(projection.nodes);
                setEdges(projection.edges);
                setError("");
            } catch (error) {
                if (active && latest === request) setError(String(error instanceof Error ? error.message : error));
            }
        };
        const unsubscribe = graph.subscribe(() => { void refresh(); });
        void refresh();
        return () => { active = false; unsubscribe(); };
    }, [graph]);

    const onNodesChange: OnNodesChange<CanvasFlowNode> = changes => {
        const next = changes.applyTo(currentNodes.current);
        currentNodes.current = next;
        setNodes(next);
        const settled = new Set(changes.toArray().filter(change =>
            change.type === "position" && change.dragging === false ||
            change.type === "dimensions" && change.resizing === false,
        ).map(change => change.id));
        if (!settled.size) return;
        const updates = nodeGeometry(next, settled);
        writes.current = writes.current.then(() => graph.saveGeometry(updates))
            .then(() => { setError(""); }, error => { setError(String(error instanceof Error ? error.message : error)); });
    };

    return <div className="okf-canvas">
        {error && <div className="okf-canvas-error" role="alert">{error}</div>}
        <div className="okf-canvas-surface" ref={canvasRef}>
            <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
                fitView minZoom={0.01} onNodeClick={(_, node) => graph.openNode(node.id)}
                nodesConnectable={false} edgesFocusable={false}
                selectionOnDrag selectionMode={SelectionMode.Partial} selectionKeyCode={null} multiSelectionKeyCode="Shift"
                selectNodesOnDrag={false} deleteKeyCode={null} panOnDrag={[1, 2]} panActivationKeyCode="Space"
                snapToGrid snapGrid={[CELL, CELL]} onNodesChange={onNodesChange}>
                <Background variant={BackgroundVariant.Dots} gap={CELL} />
                <Controls position="bottom-right" showInteractive={false} />
                <CanvasMiniMap canvasRef={canvasRef} />
            </ReactFlow>
        </div>
    </div>;
}
