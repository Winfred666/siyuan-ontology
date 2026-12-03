import { MarkerType, type Edge } from "@xyflow/react";
import type { VaultGeometry, VaultGraph, VaultNode } from "../../contracts/vault-graph";
import type { CanvasCardNode } from "../fcomponent/canvas-card";

export function projectGraph(graph: VaultGraph, ports: Omit<CanvasCardNode["data"], "record">): { nodes: CanvasCardNode[]; edges: Edge[] } {
    const ids = new Set(graph.nodes.map(node => node.id));
    const children = new Map<string | undefined, VaultNode[]>();
    for (const record of [...graph.nodes].sort((a, b) => a.id.localeCompare(b.id))) {
        const parentId = record.parentId && ids.has(record.parentId) ? record.parentId : undefined;
        const siblings = children.get(parentId) ?? [];
        siblings.push(record);
        children.set(parentId, siblings);
    }
    const layout = (parentId?: string): CanvasCardNode[] => {
        const siblings = children.get(parentId) ?? [];
        const columns = Math.max(1, Math.ceil(Math.sqrt(siblings.length)));
        const groups = siblings.map(record => {
            const descendants = layout(record.id);
            const direct = descendants.filter(node => node.parentId === record.id);
            const saved = graph.geometry[record.id];
            const width = Math.max(160, saved?.width ?? (direct.length
                ? Math.max(280, ...direct.map(node => node.position.x + node.width! + 24)) : record.prefab?.type === "a2ui" ? 480 : 280));
            const height = Math.max(100, saved?.height ?? (direct.length
                ? Math.max(160, ...direct.map(node => node.position.y + node.height! + 24)) : record.prefab?.type === "a2ui" ? 320 : 160));
            const node: CanvasCardNode = {
                id: record.id, type: direct.length ? "frame" : "canvas", parentId,
                data: { record, ...ports }, position: { x: saved?.x ?? 0, y: saved?.y ?? 0 }, width, height,
            };
            return { node, descendants, saved };
        });
        const widths = Array.from({ length: columns }, (_, column) =>
            Math.max(0, ...groups.filter((_, index) => index % columns === column).map(group => group.node.width!)));
        const rowHeights = Array.from({ length: Math.ceil(groups.length / columns) }, (_, row) =>
            Math.max(0, ...groups.slice(row * columns, (row + 1) * columns).map(group => group.node.height!)));
        return groups.flatMap(({ node, descendants, saved }, index) => {
            if (!saved) node.position = {
                x: (parentId ? 24 : 0) + widths.slice(0, index % columns).reduce((sum, width) => sum + width + 40, 0),
                y: (parentId ? 64 : 0) + rowHeights.slice(0, Math.floor(index / columns)).reduce((sum, height) => sum + height + 40, 0),
            };
            return [node, ...descendants];
        });
    };
    return {
        nodes: layout(),
        edges: graph.edges.filter(edge => !edge.id.startsWith("hierarchy:")).map(edge => ({
            ...edge, type: "floating", markerEnd: { type: MarkerType.ArrowClosed },
        })),
    };
}

export function nodeGeometry(nodes: CanvasCardNode[], ids: Set<string>): VaultGeometry {
    return Object.fromEntries(nodes.filter(node => ids.has(node.id)).map(node => [node.id, {
        x: Math.round(node.position.x), y: Math.round(node.position.y),
        width: Math.round(node.width ?? node.measured?.width ?? 280),
        height: Math.round(node.height ?? node.measured?.height ?? 160),
    }]));
}
