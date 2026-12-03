import { createContext, useContext } from "react";
import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import type { CanvasLinkActions } from "../../contracts/canvas-session";
import type { CanvasNode } from "../../contracts/document";
import { canvasColor, type CanvasFlowNode } from "../fgeneral/flow";

export const EditNode = createContext<(id: string, patch: Partial<CanvasNode>) => void>(() => {});
export const LinkActions = createContext<CanvasLinkActions | null>(null);

export function CanvasCard({ id, data: { record }, selected }: NodeProps<CanvasFlowNode>) {
    const edit = useContext(EditNode);
    const links = useContext(LinkActions);
    const link = record.type === "link" ? links?.presentLink(record) : undefined;
    const color = canvasColor(record.color);
    return <div className={`okf-canvas-card${record.type === "group" ? " okf-canvas-group" : ""}`} style={{ borderColor: color }}>
        <NodeResizer minWidth={80} minHeight={60} isVisible={selected} />
        {Object.values(Position).flatMap(position => (["source", "target"] as const).map(type =>
            <Handle key={`${type}-${position}`} id={`${type}-${position}`} type={type} position={position}
                isConnectable={false} style={{ visibility: "hidden" }} />))}
        {record.type === "text" ? <textarea className="nodrag nopan nowheel" aria-label="Canvas text"
            value={record.text} onChange={event => edit(id, { text: event.target.value })} />
            : <div className="okf-canvas-reference">
                <strong>{record.type === "group" ? record.label || "Group" : record.type}</strong>
                {record.type === "link" && (link?.canOpen
                    ? <button className="okf-canvas-link nodrag nopan" onClick={() => links?.openLink(record)}>{link.label}</button>
                    : <span>{link?.label ?? record.url}</span>)}
                {record.type === "file" && <span>{record.file}{String(record.subpath ?? "")}</span>}
            </div>}
    </div>;
}
