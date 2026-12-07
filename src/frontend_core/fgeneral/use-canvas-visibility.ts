import { useMemo } from "react";
import { useInternalNodes, useNodesStore, useOptionsStore, useShallow, useViewportStore, type Edge } from "@xyflow/react";
import type { CanvasCardNode } from "../fcomponent/canvas-card";
import { frameContents, maskCanvas } from "./canvas-visibility";

export function useCanvasVisibility(nodes: CanvasCardNode[], edges: Edge[], visible: boolean) {
    const ready = useOptionsStore(state => !!state.panZoom && !state.fitViewQueued);
    const frameIds = useNodesStore(useShallow(state => state.nodes.filter(node => node.type === "frame").map(node => node.id)));
    const frames = useInternalNodes(frameIds);
    const expanded = useViewportStore(useShallow(viewport => frames.filter(node => ready && frameContents(viewport, {
        ...node.internals.positionAbsolute,
        width: node.width ?? node.measured.width ?? 0,
        height: node.height ?? node.measured.height ?? 0,
    })).map(node => node.id)));
    return useMemo(() => maskCanvas(nodes, edges, new Set(expanded), visible), [nodes, edges, expanded, visible]);
}
