import type { Node, ReactFlowInstance } from "@xyflow/react";

export function focusCanvasNodes<NodeType extends Node>(flow: Pick<ReactFlowInstance<NodeType>, "fitView">, ids?: readonly string[]) {
    return flow.fitView({ nodes: ids?.map(id => ({ id })), padding: 0.2, minZoom: 0.01, maxZoom: 1, duration: 300 });
}
