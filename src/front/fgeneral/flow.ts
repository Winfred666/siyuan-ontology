import { MarkerType, type Edge } from "@xyflow/react";
import type { VaultGeometry, VaultGraph, VaultGraphPort } from "../../contracts/vault-graph";
import type { CanvasCardNode } from "../fcomponent/canvas-card";

export function projectGraph(graph: VaultGraph, copyNodeUri: VaultGraphPort["copyNodeUri"]): { nodes: CanvasCardNode[]; edges: Edge[] } {
    const columns = Math.max(1, Math.ceil(Math.sqrt(graph.nodes.length)));
    return {
        nodes: graph.nodes.map((record, index) => {
            const geometry = graph.geometry[record.id] ?? {
                x: (index % columns) * 320, y: Math.floor(index / columns) * 220, width: 280, height: 160,
            };
            return {
                id: record.id, type: "canvas", data: { record, copyNodeUri },
                position: { x: geometry.x, y: geometry.y }, width: geometry.width, height: geometry.height,
            };
        }),
        edges: graph.edges.map(edge => ({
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
