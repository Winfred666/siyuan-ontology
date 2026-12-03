import { useCallback, useEffect, useRef, useState } from "react";
import {
    Background, BackgroundVariant, Controls,
    ReactFlow, ReactFlowProvider, SelectionMode, useNodesState,
    useNodesInitialized, useReactFlow, type ReactFlowInstance,
} from "@xyflow/react";
import { type CanvasDocument, type CanvasNode } from "../../contracts/document";
import { CanvasFileMissing, type CanvasStore } from "../../contracts/canvas-store";
import { projectCanvas, snapshotCanvas, type CanvasFlowNode } from "./flow";
import { CanvasMiniMap } from "../fcomponent/canvas-minimap";
import { FloatingEdge } from "../fcomponent/floating-edge";
import { CanvasCard, EditNode, LinkActions } from "../fcomponent/canvas-card";
import type { CanvasLinkActions } from "../../contracts/canvas-session";
import "../design_token/canvas.scss";

const nodeTypes = { canvas: CanvasCard };
const edgeTypes = { floating: FloatingEdge };
const CELL = 20;

export interface CanvasProps {
    initialPath: string;
    store: CanvasStore;
    onPathChange?: (path: string) => void;
    links: CanvasLinkActions;
}

export function Canvas(props: CanvasProps) {
    return <ReactFlowProvider><CanvasSurface {...props} /></ReactFlowProvider>;
}

function CanvasSurface({ initialPath, onPathChange, store, links }: CanvasProps) {
    const [path, setPath] = useState(initialPath);
    const [loadedPath, setLoadedPath] = useState("");
    const [document, setDocument] = useState<CanvasDocument | null>(null);
    const [nodes, setNodes, onNodesChange] = useNodesState<CanvasFlowNode>([]);
    const [edges, setEdges] = useState<ReturnType<typeof projectCanvas>["edges"]>([]);
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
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

    const load = useCallback(async (requested: string, create = false) => {
        setBusy(true);
        setError("");
        try {
            const nextPath = requested.trim();
            let next: CanvasDocument;
            try { next = await store.readCanvas(nextPath); }
            catch (error) {
                if (!(create && error instanceof CanvasFileMissing)) throw error;
                next = { nodes: [], edges: [] };
            }
            const projection = projectCanvas(next);
            setDocument(next);
            setNodes(projection.nodes);
            setEdges(projection.edges);
            setLoadedPath(nextPath);
            setPath(nextPath);
            setDirty(create && !projection.nodes.length && !projection.edges.length);
            onPathChange?.(nextPath);
        } catch (error) { setError(String(error instanceof Error ? error.message : error)); }
        finally { setBusy(false); }
    }, [setNodes, setEdges, onPathChange, store]);

    useEffect(() => { void load(initialPath); }, [initialPath, load]);

    async function open(create = false) {
        if (dirty && !window.confirm("Discard unsaved canvas changes?")) return;
        await load(path, create);
    }
    async function save() {
        if (!document || busy) return;
        setBusy(true);
        setError("");
        try {
            const snapshot = snapshotCanvas(document, nodes);
            await store.writeCanvas(loadedPath, snapshot);
            setDirty(false);
        } catch (error) { setError(String(error instanceof Error ? error.message : error)); }
        finally { setBusy(false); }
    }
    const edit = useCallback((id: string, patch: Partial<CanvasNode>) => {
        setNodes(current => current.map(node => node.id === id ? { ...node, data: { record: { ...node.data.record, ...patch } } } : node));
        setDirty(true);
    }, [setNodes]);
    function addText() {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const position = flow.current?.screenToFlowPosition({
            x: canvas.getBoundingClientRect().left + canvas.clientWidth / 2,
            y: canvas.getBoundingClientRect().top + canvas.clientHeight / 2,
        }) ?? { x: 0, y: 0 };
        const record: CanvasNode = { id: crypto.randomUUID(), type: "text", text: "", x: Math.round(position.x), y: Math.round(position.y), width: 280, height: 160 };
        setNodes(current => [...current, ...projectCanvas({ nodes: [record], edges: [] }).nodes]);
        setDirty(true);
    }

    return <div className="okf-canvas">
        <div className="okf-canvas-toolbar">
            <input className="b3-text-field" aria-label="Canvas file path" value={path} disabled={busy} onChange={event => setPath(event.target.value)} />
            <button className="b3-button" disabled={busy} onClick={() => void open()}>Open</button>
            <button className="b3-button" disabled={busy} title="Create a missing .canvas file; existing files are opened" onClick={() => void open(true)}>New</button>
            <button className="b3-button" disabled={busy || !document || !dirty} onClick={() => void save()}>Save</button>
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
                        if (changes.toArray().some(change => change.type === "position" && change.dragging || change.type === "dimensions" && change.resizing)) setDirty(true);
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
