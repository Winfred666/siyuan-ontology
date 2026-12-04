import { useCallback, useEffect, useEffectEvent, useRef, useState, type ComponentType } from "react";
import {
    Background, BackgroundVariant,
    ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow, type OnNodesChange,
} from "@xyflow/react";
import type { BuiltinPrefabMetadata, VaultGeometry, VaultGraphPort, WebViewProps } from "../../contracts/vault-graph";
import { CELL, layoutCanvas, nodeGeometry, projectGraph } from "./flow";
import { listenForCanvasPaste, type ResolveNodeIdFromText } from "./canvas-paste";
import { CanvasControls } from "../fcomponent/canvas-controls";
import { CanvasMiniMap } from "../fcomponent/canvas-minimap";
import { FloatingEdge } from "../fcomponent/floating-edge";
import { CanvasCard, type CanvasCardNode } from "../fcomponent/canvas-card";
import { readA2UISurfaces } from "../fcomponent/a2ui-model";
import { CanvasContextMenu } from "./canvas-context-menu";
import { draftPlacement } from "./a2ui-placement";
import type { PrefabActions, PrefabProps } from "../fcomponent/prefab-registry";
import type { HostProps } from "../../contracts/host-capabilities";
import "../design_token/canvas.scss";

const nodeTypes = { canvas: CanvasCard, frame: CanvasCard };
const edgeTypes = { floating: FloatingEdge };

export interface CanvasProps extends HostProps {
    graph: VaultGraphPort & Pick<PrefabActions, "a2ui">;
    prefabs?: readonly BuiltinPrefabMetadata[];
    WebPortal: ComponentType<WebViewProps>;
    DocumentEditor: PrefabProps["DocumentEditor"];
    // TODO: Promote this injected subscription signature to contracts with its owner.
    subscribeFocus?: (listener: (id: string) => void) => () => void;
    revealNode?: (id: string) => void;
    /** Hidden notifications are ignored, not replayed on becoming visible. */
    visible?: boolean;
    resolveNodeIdFromText?: ResolveNodeIdFromText;
}

export function Canvas(props: CanvasProps) {
    return <ReactFlowProvider><CanvasSurface {...props} /></ReactFlowProvider>;
}

function CanvasSurface({ graph, WebPortal, DocumentEditor, host, prefabs, subscribeFocus, revealNode, visible = true, resolveNodeIdFromText }: CanvasProps) {
    const [nodes, setNodes] = useState<CanvasCardNode[]>([]);
    const [edges, setEdges] = useState<ReturnType<typeof projectGraph>["edges"]>([]);
    const [error, setError] = useState("");
    const [menu, setMenu] = useState<{ x: number; y: number }>();
    const [revision, setRevision] = useState(0);
    const closeMenu = useCallback(() => setMenu(undefined), []);
    const canvasRef = useRef<HTMLDivElement>(null);
    const currentNodes = useRef(nodes);
    const writes = useRef(Promise.resolve());
    const flow = useReactFlow<CanvasCardNode>();
    const lastFocusedId = useRef<string | undefined>(undefined);
    const focusNode = useEffectEvent((id: string, explicit = false) => {
        const surface = canvasRef.current;
        if (!visible || !flow.viewportInitialized || !surface?.checkVisibility({ visibilityProperty: true }) ||
            !surface.clientWidth || !surface.clientHeight) return;
        const node = flow.getInternalNode(id);
        if (!node || node.hidden || (!explicit && lastFocusedId.current === id)) return;
        lastFocusedId.current = id;
        const next = currentNodes.current.map(item => ({ ...item, selected: item.id === id }));
        currentNodes.current = next;
        setNodes(next);
        const bounds = flow.getNodesBounds([id]);
        void flow.setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2,
            { zoom: flow.getZoom(), duration: 300 });
    });

    useEffect(() => subscribeFocus?.(focusNode), [subscribeFocus]);

    useEffect(() => {
        const surface = canvasRef.current;
        if (!visible || !resolveNodeIdFromText || !surface) return;
        return listenForCanvasPaste(surface.ownerDocument, () =>
            surface.checkVisibility({ visibilityProperty: true }) && !!surface.clientWidth && !!surface.clientHeight,
        resolveNodeIdFromText, id => focusNode(id, true));
    }, [visible, resolveNodeIdFromText]);

    const saveGeometry = useCallback((updates: VaultGeometry) => {
        const drafts = currentNodes.current.filter(node => node.data.record.hasDocument === false).map(node => {
            const edit = updates[node.id];
            return edit ? { ...node, position: { x: edit.x, y: edit.y }, width: edit.width, height: edit.height } : node;
        });
        const native = currentNodes.current.filter(node => node.data.record.hasDocument !== false);
        const nativeUpdates = Object.fromEntries(Object.entries(updates).filter(([id]) => native.some(node => node.id === id)));
        const next = [...layoutCanvas(native, nativeUpdates), ...drafts];
        currentNodes.current = next;
        setNodes(next);
        if (!Object.keys(nativeUpdates).length) return;
        const geometry = nodeGeometry(next, new Set(native.map(node => node.id)));
        writes.current = writes.current.then(() => graph.saveGeometry(geometry))
            .then(() => { setError(""); }, error => { setError(String(error instanceof Error ? error.message : error)); });
    }, [graph]);

    const finishDraft = useCallback(async (draftId: string, savedId: string) => {
        const draft = currentNodes.current.find(node => node.id === draftId && node.data.record.hasDocument === false);
        if (!draft) return;
        await graph.saveGeometry({ [savedId]: nodeGeometry([draft], new Set([draftId]))[draftId] });
        currentNodes.current = currentNodes.current.filter(node => node.id !== draftId);
        setNodes(currentNodes.current);
        setRevision(value => value + 1);
    }, [graph]);

    const pasteDraft = async () => {
        if (!menu) return;
        const point = flow.screenToFlowPosition(menu, { snapToGrid: true });
        closeMenu();
        try {
            const payload = await navigator.clipboard.readText();
            readA2UISurfaces(payload);
            const placement = draftPlacement(point, currentNodes.current, id => flow.getNodesBounds([id]));
            const id = `draft:${crypto.randomUUID()}`;
            const draft: CanvasCardNode = { id, type: "canvas", ...placement, width: 480, height: 320, selected: true,
                data: { record: { id, label: "Untitled A2UI draft", parentId: placement.parentId, hasDocument: false,
                    prefab: { type: "a2ui", payload } }, actions: { ...graph, finishDraft },
                WebPortal, DocumentEditor, host, prefabs, resize: (id, geometry) => saveGeometry({ [id]: geometry }) } };
            currentNodes.current = [...currentNodes.current.map(node => ({ ...node, selected: false })), draft];
            setNodes(currentNodes.current);
            setError("");
        } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    };

    useEffect(() => {
        if (!visible) closeMenu();
    }, [visible, closeMenu]);

    useEffect(() => {
        let active = true;
        let request = 0;
        const refresh = async () => {
            const latest = ++request;
            try {
                const projection = projectGraph(await graph.readGraph(), {
                    actions: graph, WebPortal, DocumentEditor, host, prefabs, resize: (id, geometry) => saveGeometry({ [id]: geometry }),
                });
                if (!active || latest !== request) return;
                const selected = new Set(currentNodes.current.filter(node => node.selected).map(node => node.id));
                for (const node of projection.nodes) node.selected = selected.has(node.id);
                const drafts = currentNodes.current.filter(node => node.data.record.hasDocument === false);
                currentNodes.current = [...projection.nodes, ...drafts];
                setNodes(currentNodes.current);
                setEdges(projection.edges);
                setError("");
            } catch (error) {
                if (active && latest === request) setError(String(error instanceof Error ? error.message : error));
            }
        };
        const unsubscribe = graph.subscribe(() => { void refresh(); });
        void refresh();
        return () => { active = false; unsubscribe(); };
    }, [graph, WebPortal, DocumentEditor, host, prefabs, saveGeometry, revision]);

    const onNodesChange: OnNodesChange<CanvasCardNode> = changes => {
        const next = changes.applyTo(currentNodes.current);
        currentNodes.current = next;
        setNodes(next);
    };

    return <div className="okf-canvas">
        {error && <div className="okf-canvas-error" role="alert">{error}</div>}
        <div className="okf-canvas-surface" ref={canvasRef}>
            <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
                fitView minZoom={0.01} maxZoom={2}
                onPaneContextMenu={event => {
                    if (!visible) return;
                    event.preventDefault();
                    setMenu({ x: event.clientX, y: event.clientY });
                }}
                onNodeContextMenu={(event, node) => {
                    if (!visible || node.type !== "frame") return;
                    event.preventDefault();
                    setMenu({ x: event.clientX, y: event.clientY });
                }}
                onNodeClick={(event, node) => {
                    if (!visible || node.data.record.hasDocument === false ||
                        (event.target as Element).closest("button, a, input, textarea, select, [contenteditable=true], .nodrag")) return;
                    revealNode?.(node.id);
                }}
                onNodeDragStop={(_, node, moved) => saveGeometry(nodeGeometry(currentNodes.current,
                    new Set([node.id, ...moved.map(item => item.id)])))}
                onSelectionDragStop={(_, moved) => saveGeometry(nodeGeometry(currentNodes.current,
                    new Set(moved.map(item => item.id))))}
                nodesConnectable={false} edgesFocusable={false}
                selectionOnDrag selectionMode={SelectionMode.Partial} selectionKeyCode={null} multiSelectionKeyCode="Shift"
                selectNodesOnDrag={false} deleteKeyCode={null} panOnDrag={[1, 2]} panActivationKeyCode="Space"
                snapToGrid snapGrid={[CELL, CELL]} onNodesChange={onNodesChange}>
                <Background variant={BackgroundVariant.Dots} gap={CELL} />
                <CanvasControls minZoom={0.01} maxZoom={2} />
                <CanvasMiniMap canvasRef={canvasRef} />
            </ReactFlow>
            {menu && <CanvasContextMenu point={menu} close={closeMenu} paste={pasteDraft} />}
        </div>
    </div>;
}
