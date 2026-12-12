import type { HostProps } from "../fcomponent/runtime-host";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
    Background, BackgroundVariant,
    ReactFlow, ReactFlowProvider, useNodesInitialized, useReactFlow, useReactFlowStoreApi, type OnNodesChange, type XYPosition,
} from "@xyflow/react";
import type { VaultGeometry, VaultGraph } from "../../contracts/vault-graph";
import { CANVAS_INTERACTION, CELL, compactFrame, layoutCanvas, nodeGeometry, projectGraph, resizeFrame } from "./flow";
import { listenForCanvasPaste, type ResolveNodeIdFromText } from "./canvas-paste";
import { selectedDocumentIds, useDocumentDragExport } from "../fcomponent/document-link-drag";
import { CanvasDragProvider, canvasSelection } from "./canvas-drag";
import { useCanvasVisibility } from "./use-canvas-visibility";
import { CanvasControls } from "../fcomponent/canvas-controls";
import { CanvasSearchProvider, useCanvasSearch } from "../fcomponent/canvas-search-text";
import { CanvasSearch } from "../fcomponent/canvas-search";
import { useCanvasCamera, type CameraCallbacks } from "./canvas-camera";
import { focusCanvasNodes } from "./canvas-focus";
import { listenForCanvasWheel } from "./canvas-wheel";
import { FloatingEdge } from "../fcomponent/floating-edge";
import { CanvasCard, type CanvasCardNode } from "../fcomponent/canvas-card";
import { LinkedTargetOverlays } from "../fcomponent/linked-target-overlays";
import type { PrefabProps } from "../fcomponent/prefab-registry";
import "../design_token/canvas.scss";

const nodeTypes = { canvas: CanvasCard, frame: CanvasCard };
const edgeTypes = { floating: FloatingEdge };
const zoomBounds = { minZoom: 0.01, maxZoom: 2 };

export interface CanvasProps extends HostProps {
    graph: VaultGraphPort & CameraCallbacks;
    DocumentEditor: PrefabProps["DocumentEditor"];
    subscribeFocus?: (listener: (id: string) => void) => () => void;
    revealNode?: (id: string) => void;
    openDocumentMenu?: (ids: readonly string[], position: { x: number; y: number }) => void;
    visible?: boolean;
    onSelectionChange?: (ids: readonly string[]) => void;
    resolveNodeIdFromText?: ResolveNodeIdFromText;
}

export function Canvas(props: CanvasProps) {
    return <ReactFlowProvider><CanvasSearchProvider><CanvasSurface {...props} /></CanvasSearchProvider></ReactFlowProvider>;
}

function CanvasSurface({ graph, DocumentEditor, host, subscribeFocus, revealNode, openDocumentMenu, visible = true, resolveNodeIdFromText, onSelectionChange }: CanvasProps) {
    const [nodes, setNodes] = useState<CanvasCardNode[]>([]);
    const [edges, setEdges] = useState<ReturnType<typeof projectGraph>["edges"]>([]);
    const [activeNodeId, setActiveNodeId] = useState<string>();
    const camera = useCanvasCamera(graph, visible);
    const { search } = useCanvasSearch();
    const highlighted = useMemo(() => nodes.map(node => ({ ...node, className: node.id === search.activeId ? "ontology-canvas-match" : undefined })), [nodes, search.activeId]);
    const display = useCanvasVisibility(highlighted, edges, visible);
    const [error, setError] = useState("");
    const canvasRef = useRef<HTMLDivElement>(null);
    const currentNodes = useRef(nodes);
    const flow = useReactFlow<CanvasCardNode>();
    const { optionsStore } = useReactFlowStoreApi<CanvasCardNode>();
    const frameDrag = useRef<{ start: CanvasCardNode[]; position: XYPosition } | undefined>(undefined);
    const transfer = useDocumentDragExport();
    const nodesReady = useNodesInitialized();
    const pendingFocus = useRef<string | undefined>(undefined);
    useEffect(() => {
        const surface = canvasRef.current;
        if (!surface || !visible || !flow.viewportInitialized) return;
        return listenForCanvasWheel(surface, flow, zoomBounds);
    }, [flow, visible]);
    const focusNode = useCallback((id: string) => {
        const surface = canvasRef.current;
        if (!visible || !flow.viewportInitialized || !surface?.checkVisibility({ visibilityProperty: true }) ||
            !surface.clientWidth || !surface.clientHeight) return false;
        const node = flow.getInternalNode(id);
        if (!node || node.hidden) return false;
        setActiveNodeId(id);
        const next = currentNodes.current.map(item => ({ ...item, selected: item.id === id }));
        currentNodes.current = next;
        setNodes(next);
        void focusCanvasNodes(flow, [id]);
        return true;
    }, [flow, visible]);

    const followNode = useEffectEvent((id: string) => {
        pendingFocus.current = focusNode(id) ? undefined : id;
    });
    useEffect(() => {
        if (visible) return subscribeFocus?.(followNode);
    }, [subscribeFocus, visible]);
    useEffect(() => {
        if (visible && nodesReady && pendingFocus.current) followNode(pendingFocus.current);
    }, [visible, nodesReady, flow.viewportInitialized]);

    useEffect(() => {
        const surface = canvasRef.current;
        if (!visible || !resolveNodeIdFromText || !surface) return;
        return listenForCanvasPaste(surface.ownerDocument, () => {
            const focused = surface.ownerDocument.activeElement?.closest(".ontology-canvas-surface");
            return (!focused || focused === surface) && surface.checkVisibility({ visibilityProperty: true }) &&
                !!surface.clientWidth && !!surface.clientHeight;
        },
        resolveNodeIdFromText, followNode);
    }, [visible, resolveNodeIdFromText]);

    useEffect(() => {
        onSelectionChange?.(visible ? selectedDocumentIds(display.nodes) : []);
        return () => onSelectionChange?.([]);
    }, [visible, display.nodes, onSelectionChange]);

    const commitLayout = useCallback((next: CanvasCardNode[]) => {
        currentNodes.current = next;
        setNodes(next);
        const geometry = nodeGeometry(next, new Set(next.map(node => node.id)));
        void graph.saveGeometry(geometry)
            .then(() => { setError(""); }, error => { setError(String(error instanceof Error ? error.message : error)); });
    }, [graph]);
    const saveGeometry = useCallback((updates: VaultGeometry) => {
        commitLayout(layoutCanvas(currentNodes.current, updates));
    }, [commitLayout]);

    useEffect(() => {
        let active = true;
        let request = 0;
        const refresh = async () => {
            const latest = ++request;
            const before = new Map(currentNodes.current.map(node => [node.id, node]));
            try {
                const snapshot = await graph.readGraph();
                if (!active || latest !== request) return;
                const edited = new Set(currentNodes.current.filter(node => {
                    const previous = before.get(node.id);
                    return node.dragging || node.resizing || previous && (node.position.x !== previous.position.x || node.position.y !== previous.position.y ||
                        node.width !== previous.width || node.height !== previous.height);
                }).map(node => node.id));
                snapshot.geometry = { ...snapshot.geometry, ...nodeGeometry(currentNodes.current, edited) };
                const projection = projectGraph(snapshot, {
                    actions: graph, DocumentEditor, host, compactFrame: id => saveGeometry(compactFrame(currentNodes.current, id)),
                    resize: (id, geometry) => saveGeometry({ [id]: geometry }),
                });
                const missing = new Set(projection.nodes.filter(node => !snapshot.geometry[node.id]).map(node => node.id));
                if (missing.size) {
                    const geometry = nodeGeometry(projection.nodes, missing);
                    void graph.saveGeometry(geometry).catch(error => setError(String(error instanceof Error ? error.message : error)));
                }
                const current = new Map(currentNodes.current.map(node => [node.id, node]));
                for (const node of projection.nodes) {
                    const previous = current.get(node.id);
                    node.selected = previous?.selected ?? false;
                    node.dragging = previous?.dragging;
                    node.resizing = previous?.resizing;
                }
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
    }, [graph, DocumentEditor, host, saveGeometry, visible]);

    const selectSearchMatch = useCallback((id?: string) => {
        if (id) { focusNode(id); return; }
        setActiveNodeId(undefined);
        const next = currentNodes.current.map(node => ({ ...node, selected: node.id === id }));
        currentNodes.current = next;
        setNodes(next);
    }, [focusNode]);

    const onNodesChange: OnNodesChange<CanvasCardNode> = changes => {
        const resize = changes.getByType("dimensions").find(change => change.resizing !== undefined);
        const current = currentNodes.current;
        const frame = resize && current.find(node => node.id === resize.id && node.type === "frame");
        let next: CanvasCardNode[];
        if (frame && resize?.dimensions) {
            if (!resize.resizing) {
                if (frameDrag.current) commitLayout(current);
                frameDrag.current = undefined;
                return;
            }
            const start = frameDrag.current?.start ?? current;
            const position = changes.getByType("position").find(change => change.id === frame.id)?.position ??
                frameDrag.current?.position ?? frame.position;
            frameDrag.current = { start, position };
            next = layoutCanvas(start, resizeFrame(start, frame.id, { ...position, ...resize.dimensions }));
        } else next = changes.applyTo(current);
        currentNodes.current = next;
        setNodes(next);
    };

    return <CanvasDragProvider<CanvasCardNode> transfer={transfer}><div className="ontology-canvas">
        {(error || camera.error) && <div className="ontology-canvas-error" role="alert">{error || camera.error}</div>}
        <div className="ontology-canvas-surface" ref={canvasRef} tabIndex={0} aria-label="Canvas"
            onContextMenuCapture={event => {
                const element = (event.target as Element).closest<HTMLElement>(".react-flow__node");
                if (!visible || !openDocumentMenu || !element && !(event.target as Element).closest(".react-flow__nodesselection-rect")) return;
                const ids = canvasSelection(flow.getNodes(), element?.dataset.id).filter(node => node.data.record.hasDocument !== false).map(node => node.data.record.id);
                if (!ids.length) return;
                event.preventDefault();
                event.stopPropagation();
                openDocumentMenu(ids, { x: event.clientX, y: event.clientY });
            }}
            onPointerDown={event => {
                if (!(event.target as Element).closest('button, a, input, textarea, select, [contenteditable], [data-canvas-editor]'))
                    canvasRef.current?.focus({ preventScroll: true });
            }}>
            <CanvasSearch surfaceRef={canvasRef} nodes={nodes} visible={visible} select={selectSearchMatch} />
            {camera.loaded && <ReactFlow onlyRenderVisibleElements nodes={display.nodes} edges={display.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
                proOptions={{ hideAttribution: true }} defaultViewport={camera.camera} {...zoomBounds} onMoveEnd={camera.onMoveEnd}
                onNodeClick={(event, node) => {
                    if (!visible) return;
                    setActiveNodeId(node.id);
                    if (node.data.contentsVisible && (event.target as Element).closest(".ontology-card-header"))
                        optionsStore.getState().addSelectedNodes([node.id]);
                    if (node.data.record.hasDocument === false ||
                        (event.target as Element).closest("button, a, input, textarea, select, [contenteditable=true], .nodrag")) return;
                    revealNode?.(node.id);
                }}
                onPaneClick={() => setActiveNodeId(undefined)} onSelectionStart={() => setActiveNodeId(undefined)}
                onNodeDragStop={(_, node, moved) => saveGeometry(nodeGeometry(currentNodes.current,
                    new Set([node.id, ...moved.map(item => item.id)])))}
                onSelectionDragStop={(_, moved) => saveGeometry(nodeGeometry(currentNodes.current,
                    new Set(moved.map(item => item.id))))}
                {...CANVAS_INTERACTION} onNodesChange={onNodesChange}>
                <Background variant={BackgroundVariant.Dots} gap={CELL} />
                {visible && <LinkedTargetOverlays key={activeNodeId} activeId={activeNodeId} nodes={display.nodes} edges={edges} nodeTypes={nodeTypes} />}
                <CanvasControls canvasRef={canvasRef} onPanStart={camera.onMinimapStart} onPanEnd={camera.onMinimapEnd}
                    {...zoomBounds} />
            </ReactFlow>}
        </div>
    </div></CanvasDragProvider>;
}

export interface VaultGraphPort {
    readGraph(): Promise<VaultGraph>;
    saveGeometry(updates: VaultGeometry): Promise<void>;
    subscribe(listener: () => void): () => void;
    openNode(id: string): void;
    openInTab(id: string): void;
    copyNodeUri(ids: string | readonly string[]): Promise<void>;
}
