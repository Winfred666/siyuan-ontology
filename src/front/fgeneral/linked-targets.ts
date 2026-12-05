import type { Edge } from "@xyflow/react";
import type { CanvasCardNode } from "../fcomponent/canvas-card";

export function linkedTargets(nodes: CanvasCardNode[], edges: Edge[], activeId?: string): CanvasCardNode[] {
    const active = nodes.find(node => node.id === activeId && node.selected && !node.hidden && !node.data.masked);
    if (!active) return [];
    const ids = new Set(edges.filter(edge => !edge.id.startsWith("hierarchy:")).flatMap(edge =>
        edge.source === active.id ? [edge.target] : edge.target === active.id ? [edge.source] : []));
    return nodes.filter(node => ids.has(node.id) && node.id !== active.id && node.parentId !== active.parentId);
}
