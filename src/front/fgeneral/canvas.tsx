import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import {
    Background, BackgroundVariant, Controls,
    ReactFlow, ReactFlowProvider, SelectionMode, type OnNodesChange,
} from "@xyflow/react";
import type { VaultGeometry, VaultGraphPort, WebViewProps } from "../../contracts/vault-graph";
import { nodeGeometry, projectGraph } from "./flow";
import { CanvasMiniMap } from "../fcomponent/canvas-minimap";
import { FloatingEdge } from "../fcomponent/floating-edge";
import { CanvasCard, type CanvasCardNode } from "../fcomponent/canvas-card";
import "../design_token/canvas.scss";

const nodeTypes = { canvas: CanvasCard, frame: CanvasCard };
const edgeTypes = { floating: FloatingEdge };
const CELL = 20;

export interface CanvasProps {
    graph: Omit<VaultGraphPort, "openInTab">;
    WebPortal: ComponentType<WebViewProps>;
}

export function Canvas(props: CanvasProps) {
    return <ReactFlowProvider><CanvasSurface {...props} /></ReactFlowProvider>;
}

function CanvasSurface({ graph, WebPortal }: CanvasProps) {
    const [nodes, setNodes] = useState<CanvasCardNode[]>([]);
    const [edges, setEdges] = useState<ReturnType<typeof projectGraph>["edges"]>([]);
    const [error, setError] = useState("");
    const canvasRef = useRef<HTMLDivElement>(null);
    const currentNodes = useRef(nodes);
    const writes = useRef(Promise.resolve());
    const saveGeometry = useCallback((updates: VaultGeometry) => {
        writes.current = writes.current.then(() => graph.saveGeometry(updates))
            .then(() => { setError(""); }, error => { setError(String(error instanceof Error ? error.message : error)); });
    }, [graph]);

    useEffect(() => {
        let active = true;
        let request = 0;
        const refresh = async () => {
            const latest = ++request;
            try {
                const projection = projectGraph(await graph.readGraph(), {
                    actions: graph, WebPortal, resize: (id, geometry) => saveGeometry({ [id]: geometry }),
                });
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
    }, [graph, WebPortal, saveGeometry]);

    const onNodesChange: OnNodesChange<CanvasCardNode> = changes => {
        const next = changes.applyTo(currentNodes.current);
        currentNodes.current = next;
        setNodes(next);
    };

    return <div className="okf-canvas">
        {error && <div className="okf-canvas-error" role="alert">{error}</div>}
        <div className="okf-canvas-surface" ref={canvasRef}>
            <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
                fitView minZoom={0.01}
                onNodeDragStop={(_, node, moved) => saveGeometry(nodeGeometry(currentNodes.current,
                    new Set([node.id, ...moved.map(item => item.id)])))}
                onSelectionDragStop={(_, moved) => saveGeometry(nodeGeometry(currentNodes.current,
                    new Set(moved.map(item => item.id))))}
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
