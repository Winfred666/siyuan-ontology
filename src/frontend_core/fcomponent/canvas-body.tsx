import { useInternalNode, useOptionsStore, useViewportStore } from "@xyflow/react";
import { intersectsViewport } from "../fgeneral/canvas-visibility";
import { Prefab, type PrefabProps } from "./prefab-registry";

export function useNodeVisible(id: string): boolean {
    const node = useInternalNode(id);
    const ready = useOptionsStore(state => !!state.panZoom && !state.fitViewQueued);
    return useViewportStore(viewport => !!node && ready && intersectsViewport(viewport, {
        ...node.internals.positionAbsolute,
        width: node.width ?? node.measured.width ?? 0,
        height: node.height ?? node.measured.height ?? 0,
    }));
}

export function CanvasBody({ detail, masked, visible, ...props }: PrefabProps & { detail: number; masked: boolean; visible: boolean }) {
    const mount = visible && detail === 1 && !masked;
    return <div className="ontology-card-content" hidden={!mount} data-body-mounted={mount}>
        {mount && <Prefab {...props} />}
    </div>;
}
