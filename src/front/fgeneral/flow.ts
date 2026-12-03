import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type { CanvasDocument, CanvasNode } from "../../contracts/document";

export type CanvasFlowNode = Node<{ record: CanvasNode }, "canvas">;
const colors = ["#e05252", "#dc8a35", "#bfa52f", "#50a568", "#44a5b5", "#9c6bc4"];
export const canvasColor = (color?: string) => colors[Number(color) - 1] ?? (/^#[\da-f]{6}$/i.test(color ?? "") ? color : undefined);

export function projectCanvas(document: CanvasDocument): { nodes: CanvasFlowNode[]; edges: Edge[] } {
    return {
        nodes: document.nodes.map((record, zIndex) => ({
            id: record.id, type: "canvas", data: { record }, zIndex,
            position: { x: record.x, y: record.y }, width: record.width, height: record.height,
        })),
        edges: document.edges.map(edge => {
            const color = canvasColor(edge.color) ?? "var(--canvas-on-surface)";
            return {
                id: edge.id, source: edge.fromNode, target: edge.toNode,
                type: edge.fromSide || edge.toSide ? "default" : "floating",
                sourceHandle: edge.fromSide ? `source-${edge.fromSide}` : undefined,
                targetHandle: edge.toSide ? `target-${edge.toSide}` : undefined,
                label: edge.label, style: { stroke: color },
                markerStart: edge.fromEnd === "arrow" ? { type: MarkerType.ArrowClosed, color } : undefined,
                markerEnd: edge.toEnd === "none" ? undefined : { type: MarkerType.ArrowClosed, color },
            };
        }),
    };
}

export function snapshotCanvas(document: CanvasDocument, nodes: CanvasFlowNode[]): CanvasDocument {
    return { ...document, nodes: nodes.map(node => ({
        ...node.data.record, x: Math.round(node.position.x), y: Math.round(node.position.y),
        width: Math.round(node.width ?? node.data.record.width), height: Math.round(node.height ?? node.data.record.height),
    })) };
}
