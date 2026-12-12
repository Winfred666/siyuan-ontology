import { useNodesStore, useViewportStore } from "@xyflow/react";
import { NodeSearchTitle } from "./canvas-search-text";
import "./frame-summary.scss";
import { useContext } from "react";
import { CanvasDragEnabled } from "../fgeneral/canvas-drag";

export function FrameSummary({ id, label, width }: { id: string; label: string; width: number }) {
    const zoom = useViewportStore(state => state.transform[2]);
    const count = useNodesStore(state => state.parentLookup.get(id)?.size ?? 0);
    const drag = useContext(CanvasDragEnabled);
    return <div onDragStartCapture={event => {
        const frame = event.currentTarget;
        const { left, top, width, height } = frame.getBoundingClientRect();
        const preview = frame.cloneNode(true) as HTMLElement;
        Object.assign(preview.style, { position: "absolute", left: "-10000px", width: `${width}px`, height: `${height}px` });
        preview.querySelector("div")!.style.transform = "none";
        frame.after(preview);
        event.dataTransfer.setDragImage(preview, event.clientX - left, event.clientY - top);
        requestAnimationFrame(() => preview.remove());
    }} draggable={drag || undefined} data-canvas-drag-handle={drag || undefined} className={`ontology-frame-summary${drag ? " nodrag nopan" : ""}`} title={`${label}: ${count} items`}>
        <div style={{ transform: `scale(${1 / zoom})`, maxWidth: Math.max(0, width * zoom - 16) }}>
            <NodeSearchTitle id={id} label={label} compact={false} /><span>{count} items</span>
        </div>
    </div>;
}
