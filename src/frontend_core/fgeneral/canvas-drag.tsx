import { useEffect, type ReactNode } from "react";
import { CanvasDragEnabled } from "../fcomponent/document-link-drag";
import { useOptionsStore, useReactFlow, useReactFlowStoreApi, type Node, type XYPosition } from "@xyflow/react";

export type CanvasDragTransfer<NodeType extends Node> = (selection: readonly NodeType[], transfer: DataTransfer) => void;
export { CanvasDragEnabled };
const HANDLE = "[data-canvas-drag-handle], .react-flow__nodesselection-rect";
const CONTROL = "button, a, input, textarea, select, [contenteditable=true]";

export function canvasSelection<NodeType extends Node>(nodes: readonly NodeType[], sourceId?: string): NodeType[] {
    const source = nodes.find(node => node.id === sourceId);
    return nodes.filter(node => !node.hidden && node.draggable !== false &&
        (source && !source.selected ? node.id === source.id : node.selected));
}

export function dragRoots<NodeType extends Node>(nodes: readonly NodeType[], selection: readonly NodeType[]) {
    const parents = new Map(nodes.map(node => [node.id, node.parentId]));
    const selected = new Set(selection.map(node => node.id));
    return selection.filter(node => {
        for (let id = node.parentId; id; id = parents.get(id)) {
            if (selected.has(id)) return false;
        }
        return true;
    });
}

export function edgePan(point: XYPosition, bounds: { left: number; right: number; top: number; bottom: number }, speed: number): XYPosition {
    if (point.x < bounds.left || point.x >= bounds.right || point.y < bounds.top || point.y >= bounds.bottom) return { x: 0, y: 0 };
    const edge = (before: number, after: number) => speed * (Math.max(0, 1 - before / 40) - Math.max(0, 1 - after / 40));
    return { x: edge(point.x - bounds.left, bounds.right - point.x), y: edge(point.y - bounds.top, bounds.bottom - point.y) };
}

export function translateSelection<NodeType extends Node>(nodes: readonly NodeType[], delta: XYPosition, grid?: readonly [number, number]): NodeType[] {
    const anchor = nodes[0].position;
    const x = grid ? Math.round((anchor.x + delta.x) / grid[0]) * grid[0] - anchor.x : delta.x;
    const y = grid ? Math.round((anchor.y + delta.y) / grid[1]) * grid[1] - anchor.y : delta.y;
    return nodes.map(node => ({ ...node, position: { x: node.position.x + x, y: node.position.y + y } }));
}

export function CanvasDragProvider<NodeType extends Node>({ children, transfer }: { children: ReactNode; transfer?: CanvasDragTransfer<NodeType> }) {
    const flow = useReactFlow<NodeType>();
    const { optionsStore } = useReactFlowStoreApi<NodeType>();
    const root = useOptionsStore(state => state.domNode);
    useEffect(() => {
        if (!root || !transfer) return;
        const doc = root.ownerDocument;
        const win = doc.defaultView!;
        let intent: { handle: HTMLElement; origin: XYPosition } | undefined;
        let cancel: (() => void) | undefined;
        const handle = (event: Event) => event.target instanceof Element && event.target.closest(".react-flow") === root
            ? event.target.closest<HTMLElement>(HANDLE) : null;
        const down = (event: PointerEvent) => {
            const target = handle(event);
            intent = target && !(event.target as Element).closest(CONTROL) ? { handle: target, origin: { x: event.clientX, y: event.clientY } } : undefined;
            if (intent) intent.handle.draggable = true;
        };
        const mouse = (event: MouseEvent) => { if (intent && handle(event)) event.stopPropagation(); };
        const start = (event: DragEvent) => {
            if (!handle(event)) return;
            if (!intent || !event.dataTransfer) { event.preventDefault(); return; }
            event.stopPropagation();
            cancel?.();
            const sourceId = intent.handle.closest<HTMLElement>(".react-flow__node")?.dataset.id;
            const nodes = flow.getNodes();
            const selection = canvasSelection(nodes, sourceId);
            if (!selection.length) { event.preventDefault(); return; }
            transfer(selection, event.dataTransfer);
            const originals = dragRoots(nodes, selection);
            const camera = flow.getViewport();
            const anchor = flow.screenToFlowPosition(intent.origin, { snapToGrid: false });
            let pointer = intent.origin, latest = originals, outside = false, live = true, committed = false, panning = false, frame = 0;
            const inside = (point: XYPosition) => {
                const rect = root.getBoundingClientRect();
                return point.x >= rect.left && point.x < rect.right && point.y >= rect.top && point.y < rect.bottom;
            };
            const apply = (dragging: boolean) => optionsStore.getState().emitNodeChanges(latest.map(node => ({ type: "position", id: node.id, position: node.position, dragging })));
            const restore = () => {
                latest = originals; apply(false);
                const current = flow.getViewport();
                if (current.x !== camera.x || current.y !== camera.y || current.zoom !== camera.zoom) void flow.setViewport(camera);
            };
            const paint = () => {
                const point = flow.screenToFlowPosition(pointer, { snapToGrid: false });
                const state = optionsStore.getState();
                latest = translateSelection(originals, { x: point.x - anchor.x, y: point.y - anchor.y }, state.snapToGrid ? state.snapGrid : undefined);
                apply(true);
            };
            const schedule = () => { if (live && !outside && !panning && !frame) frame = win.requestAnimationFrame(tick); };
            const tick = async () => {
                frame = 0;
                if (!live || outside) return;
                const state = optionsStore.getState(), velocity = edgePan(pointer, root.getBoundingClientRect(), state.autoPanSpeed);
                if (!state.autoPanOnNodeDrag || !velocity.x && !velocity.y) return;
                panning = true; await state.panBy(velocity); panning = false;
                if (live && !outside) { paint(); schedule(); }
                else if (!committed) restore();
            };
            const move = (event: DragEvent) => {
                pointer = { x: event.clientX, y: event.clientY };
                if (!inside(pointer)) {
                    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
                    if (!outside) restore();
                    outside = true; win.cancelAnimationFrame(frame); frame = 0;
                    return;
                }
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
                outside = false; paint(); schedule();
            };
            const enter = (event: DragEvent) => {
                if (inside({ x: event.clientX, y: event.clientY })) {
                    event.preventDefault();
                    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
                }
            };
            const leave = (event: DragEvent) => { if (!inside({ x: event.clientX, y: event.clientY })) move(event); };
            const cleanup = () => {
                live = false; win.cancelAnimationFrame(frame);
                doc.removeEventListener("dragenter", enter, true);
                doc.removeEventListener("dragover", move, true);
                doc.removeEventListener("drop", drop, true);
                doc.removeEventListener("dragend", end, true);
                root.removeEventListener("dragleave", leave);
                cancel = undefined;
            };
            const end = () => { restore(); cleanup(); };
            const drop = (event: DragEvent) => {
                if (!inside({ x: event.clientX, y: event.clientY })) { outside = true; restore(); return; }
                move(event); event.stopPropagation(); apply(false); committed = true;
                const state = optionsStore.getState();
                state.onNodeDragStop?.(event, latest.find(node => node.id === sourceId) ?? latest[0], latest);
                cleanup();
            };
            cancel = end;
            doc.addEventListener("dragenter", enter, true);
            doc.addEventListener("dragover", move, true);
            doc.addEventListener("drop", drop, true);
            doc.addEventListener("dragend", end, true);
            root.addEventListener("dragleave", leave);
        };
        root.addEventListener("pointerdown", down, true);
        root.addEventListener("mousedown", mouse, true);
        root.addEventListener("dragstart", start, true);
        return () => {
            cancel?.();
            root.removeEventListener("pointerdown", down, true);
            root.removeEventListener("mousedown", mouse, true);
            root.removeEventListener("dragstart", start, true);
        };
    }, [root, flow, optionsStore, transfer]);
    return <CanvasDragEnabled value={!!transfer}>{children}</CanvasDragEnabled>;
}
