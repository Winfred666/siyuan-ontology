import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
    Background, BackgroundVariant, Controls,
    ReactFlow, ReactFlowProvider, SelectionMode, useNodesState,
    useNodesInitialized, useReactFlow, type ReactFlowInstance,
} from "@xyflow/react";
import { type CanvasDocument, type CanvasNode } from "../../contracts/document";
import { projectCanvas, snapshotCanvas, type CanvasFlowNode } from "./flow";
import { CanvasMiniMap } from "../fcomponent/canvas-minimap";
import { FloatingEdge } from "../fcomponent/floating-edge";
import { CanvasCard, EditNode, LinkActions } from "../fcomponent/canvas-card";
import type { CanvasLinkActions, CanvasSession } from "../../contracts/canvas-session";
import "../design_token/canvas.scss";

const nodeTypes = { canvas: CanvasCard };
const edgeTypes = { floating: FloatingEdge };
const CELL = 20;

export interface CanvasProps {
    session: CanvasSession;
    links: CanvasLinkActions;
}

export function Canvas(props: CanvasProps) {
    return <ReactFlowProvider><CanvasSurface {...props} /></ReactFlowProvider>;
}

function CanvasSurface({ session, links }: CanvasProps) {
    const { path: loadedPath, document, dirty, busy, error } = useSyncExternalStore(session.subscribe, session.getSnapshot);
    const [path, setPath] = useState(loadedPath);
    const [nodes, setNodes, onNodesChange] = useNodesState<CanvasFlowNode>([]);
    const [edges, setEdges] = useState<ReturnType<typeof projectCanvas>["edges"]>([]);
    useLayoutEffect(() => {
        const projection = document ? projectCanvas(document) : { nodes: [], edges: [] };
        setPath(loadedPath);
        setNodes(projection.nodes);
        setEdges(projection.edges);
    }, [document, loadedPath, session, setNodes, setEdges]);
    const canvasRef = useRef<HTMLDivElement>(null);
    const flow = useRef<ReactFlowInstance<CanvasFlowNode>>(null);
    const initialized = useNodesInitialized();
    const { fitView } = useReactFlow();
    const framed = useRef<CanvasDocument | null>(null);
    useEffect(() => {
        if (initialized && document && framed.current !== document) {
            framed.current = document;
            void fitView();
        }
    }, [initialized, document, fitView]);

    function save() {
        if (document) void session.save(snapshotCanvas(document, nodes));
    }
    const edit = useCallback((id: string, patch: Partial<CanvasNode>) => {
        setNodes(current => current.map(node => node.id === id ? { ...node, data: { record: { ...node.data.record, ...patch } } } : node));
        session.markDirty();
    }, [setNodes, session]);
    function addText() {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const position = flow.current?.screenToFlowPosition({
            x: canvas.getBoundingClientRect().left + canvas.clientWidth / 2,
            y: canvas.getBoundingClientRect().top + canvas.clientHeight / 2,
        }) ?? { x: 0, y: 0 };
        const record: CanvasNode = { id: crypto.randomUUID(), type: "text", text: "", x: Math.round(position.x), y: Math.round(position.y), width: 280, height: 160 };
        setNodes(current => [...current, ...projectCanvas({ nodes: [record], edges: [] }).nodes]);
        session.markDirty();
    }

    return <div className="okf-canvas">
        <div className="okf-canvas-toolbar">
            <input className="b3-text-field" aria-label="Canvas file path" value={path} disabled={busy} onChange={event => setPath(event.target.value)} />
            <button className="b3-button" disabled={busy} onClick={() => void session.open(path)}>Open</button>
            <button className="b3-button" disabled={busy} title="Create a missing .canvas file; existing files are opened" onClick={() => void session.newDocument(path)}>New</button>
            <button className="b3-button" disabled={busy || !document || !dirty} onClick={save}>Save</button>
            <button className="b3-button" disabled={busy || !document} onClick={addText}>Add text</button>
            <span role="status">{busy ? "Working…" : dirty ? "Unsaved changes: save before closing" : document ? loadedPath : "Open a .canvas file"}</span>
        </div>
        {error && <div className="okf-canvas-error" role="alert">{error}</div>}
        <div className="okf-canvas-surface" ref={canvasRef} inert={busy || !document}>
            <EditNode.Provider value={edit}>
                <LinkActions.Provider value={links}>
                <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
                    onInit={instance => { flow.current = instance; }} fitView minZoom={0.01}
                    nodesConnectable={false} edgesFocusable={false}
                    selectionOnDrag selectionMode={SelectionMode.Partial} selectionKeyCode={null} multiSelectionKeyCode="Shift"
                    selectNodesOnDrag={false} deleteKeyCode={null} panOnDrag={[1, 2]} panActivationKeyCode="Space"
                    snapToGrid snapGrid={[CELL, CELL]}
                    onNodesChange={changes => {
                        if (changes.toArray().some(change => change.type === "position" && change.dragging || change.type === "dimensions" && change.resizing)) session.markDirty();
                        onNodesChange(changes);
                    }}>
                    <Background variant={BackgroundVariant.Dots} gap={CELL} />
                    <Controls position="bottom-right" showInteractive={false} />
                    <CanvasMiniMap canvasRef={canvasRef} />
                </ReactFlow>
                </LinkActions.Provider>
            </EditNode.Provider>
        </div>
    </div>;
}
