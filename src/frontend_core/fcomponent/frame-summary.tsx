import { useNodesStore, useViewportStore } from "@xyflow/react";
import { NodeSearchTitle } from "./canvas-search-text";
import "./frame-summary.scss";
import { useContext } from "react";
import { CanvasDragEnabled } from "../fgeneral/canvas-drag";

export function FrameSummary({ id, label, width }: { id: string; label: string; width: number }) {
    const zoom = useViewportStore(state => state.transform[2]);
    const count = useNodesStore(state => state.parentLookup.get(id)?.size ?? 0);
    const drag = useContext(CanvasDragEnabled);
    return <div draggable={drag || undefined} data-canvas-drag-handle={drag || undefined} className={`ontology-frame-summary${drag ? " nodrag nopan" : ""}`} title={`${label}: ${count} items`}>
        <div style={{ transform: `scale(${1 / zoom})`, maxWidth: Math.max(0, width * zoom - 16) }}>
            <NodeSearchTitle id={id} label={label} compact={false} /><span>{count} items</span>
        </div>
    </div>;
}
