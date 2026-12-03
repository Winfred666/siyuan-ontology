import { useState } from "react";
import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import type { CanvasFlowNode } from "../fgeneral/flow";

export function CanvasCard({ data: { record, copyNodeUri }, selected }: NodeProps<CanvasFlowNode>) {
    const [error, setError] = useState("");
    return <div className="okf-canvas-card">
        <NodeResizer minWidth={80} minHeight={60} isVisible={selected} />
        {Object.values(Position).flatMap(position => (["source", "target"] as const).map(type =>
            <Handle key={`${type}-${position}`} id={`${type}-${position}`} type={type} position={position}
                isConnectable={false} style={{ visibility: "hidden" }} />))}
        <strong>{record.label}</strong>
        <div><button type="button" className="okf-canvas-link nodrag nopan" onClick={event => {
            event.stopPropagation();
            void copyNodeUri(record.id).then(() => setError(""), reason =>
                setError(reason instanceof Error ? reason.message : String(reason)));
        }}>Copy link</button></div>
        {error && <div role="alert">{error}</div>}
    </div>;
}
