import { useNodesStore, useViewportStore } from "@xyflow/react";
import { NodeSearchTitle } from "./canvas-search-text";
import "./frame-summary.scss";

export function FrameSummary({ id, label, width }: { id: string; label: string; width: number }) {
    const zoom = useViewportStore(state => state.transform[2]);
    const count = useNodesStore(state => state.parentLookup.get(id)?.size ?? 0);
    return <div className="okf-frame-summary" title={`${label}: ${count} items`}>
        <div style={{ transform: `scale(${1 / zoom})`, maxWidth: Math.max(0, width * zoom - 16) }}>
            <NodeSearchTitle id={id} label={label} compact={false} /><span>{count} items</span>
        </div>
    </div>;
}
