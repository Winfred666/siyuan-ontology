import { useState } from "react";
import { useInternalNode, useOptionsStore, useViewportStore } from "@xyflow/react";
import { intersectsViewport } from "../fgeneral/canvas-visibility";
import { Prefab, type PrefabProps } from "./prefab-registry";

export function CanvasBody({ detail, masked, ...props }: PrefabProps & { detail: number; masked: boolean }) {
    const node = useInternalNode(props.node.id);
    const ready = useOptionsStore(state => !!state.panZoom && !state.fitViewQueued);
    const visible = useViewportStore(viewport => !!node && ready && intersectsViewport(viewport, {
        ...node.internals.positionAbsolute,
        width: node.width ?? node.measured.width ?? 0,
        height: node.height ?? node.measured.height ?? 0,
    }));
    const [visited, setVisited] = useState(false);
    const mount = visited || (visible && detail > 0 && !masked);
    if (mount && !visited) setVisited(true);
    return <div className="okf-card-content" hidden={detail === 0 || masked} inert={detail < 1 || masked}
        style={{ opacity: detail }} data-body-mounted={mount}>
        {mount && <Prefab {...props} interactive={!!props.interactive && detail === 1 && !masked} />}
    </div>;
}
