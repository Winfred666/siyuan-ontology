import type { Edge, Rect, ViewportStore } from "@xyflow/react";
import type { CanvasCardNode } from "../fcomponent/canvas-card";

export function intersectsViewport({ width, height, transform: [tx, ty, zoom] }: ViewportStore, bounds: Rect): boolean {
    if (!width || !height || !bounds.width || !bounds.height) return false;
    const left = bounds.x * zoom + tx, top = bounds.y * zoom + ty;
    return left < width && top < height && left + bounds.width * zoom > 0 && top + bounds.height * zoom > 0;
}

export function frameContents(viewport: ViewportStore, bounds: Rect): boolean {
    return intersectsViewport(viewport, bounds) &&
        bounds.width * viewport.transform[2] >= 320 && bounds.height * viewport.transform[2] >= 180;
}

export function maskCanvas(nodes: CanvasCardNode[], edges: Edge[], expanded: ReadonlySet<string>, visible = true) {
    const byId = new Map(nodes.map(node => [node.id, node]));
    const masked = new Set<string>();
    for (const node of nodes) {
        if (node.hidden) masked.add(node.id);
        if (node.dragging) continue;
        let parent = node.parentId ? byId.get(node.parentId) : undefined;
        while (parent) {
            if (parent.hidden || (parent.type === "frame" && !expanded.has(parent.id))) {
                masked.add(node.id);
                break;
            }
            parent = parent.parentId ? byId.get(parent.parentId) : undefined;
        }
    }
    return {
        nodes: nodes.map(node => {
            const hidden = masked.has(node.id);
            const background = node.type === "frame" && expanded.has(node.id);
            return {
                ...node,
                data: { ...node.data, masked: hidden || !visible, contentsVisible: !hidden && expanded.has(node.id) },
                ...(background && { dragHandle: ".ontology-card-header" }),
                ...((hidden || background) && {
                    selected: hidden ? false : node.selected, draggable: hidden ? false : node.draggable, selectable: false, focusable: false,
                    style: { ...node.style, pointerEvents: "none" as const, ...(hidden && { visibility: "hidden" as const }) },
                    ...(hidden && { domAttributes: { ...node.domAttributes, "aria-hidden": true } }),
                }),
            };
        }),
        edges: edges.filter(edge => {
            const source = byId.get(edge.source), target = byId.get(edge.target);
            return source && target && source.type !== "frame" && target.type !== "frame" &&
                source.parentId === target.parentId && !masked.has(source.id) && !masked.has(target.id);
        }),
    };
}
