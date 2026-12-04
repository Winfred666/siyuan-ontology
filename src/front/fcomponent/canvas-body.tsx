import { useState } from "react";
import { useInternalNode, useOptionsStore, useViewportStore } from "@xyflow/react";
import { intersectsViewport } from "../fgeneral/canvas-visibility";
import { Prefab, type PrefabProps } from "./prefab-registry";

export function CanvasBody({ iconOnly, masked, ...props }: PrefabProps & { iconOnly: boolean; masked: boolean }) {
    const node = useInternalNode(props.node.id);
    const ready = useOptionsStore(state => !!state.panZoom && !state.fitViewQueued);
    const visible = useViewportStore(viewport => !!node && ready && intersectsViewport(viewport, {
        ...node.internals.positionAbsolute,
        width: node.width ?? node.measured.width ?? 0,
        height: node.height ?? node.measured.height ?? 0,
    }));
    const [visited, setVisited] = useState(false);
    const mount = visited || (visible && !iconOnly && !masked);
    if (mount && !visited) setVisited(true);
    return <div className="okf-card-content" hidden={iconOnly || masked} inert={masked}
        data-body-mounted={mount}>
        {mount && <Prefab {...props} interactive={!!props.interactive && !iconOnly && !masked} />}
    </div>;
}
