import { useContext, useState, type ReactNode } from "react";
import type { PrefabProps } from "./prefab-registry";
import { FileCode, SquareArrowOutUpRight } from "lucide-react";
import { NodeSearchTitle } from "./canvas-search-text";
import { DocumentIconRenderer } from "./document-icon";
import { CanvasDragEnabled } from "../fgeneral/canvas-drag";
export function CardHeader({ node, mode, actions, view = node.prefab?.type === "openui", compact = false, homeFrame, iconView }: Pick<PrefabProps, "node" | "mode" | "actions"> & { view?: boolean; compact?: boolean; homeFrame?: string; iconView?: ReactNode }) {
    const DocumentIcon = useContext(DocumentIconRenderer);
    const [error, setError] = useState("");
    const hasDocument = node.hasDocument !== false;
    const drag = useContext(CanvasDragEnabled) && hasDocument;
    const openOriginal = () => {
        try {
            actions.openNode(node.id);
            setError("");
        } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    };
    const openLabel = homeFrame === undefined ? "Open original document" : "Jump";
    const heading = <>
        {iconView ?? <DocumentIcon icon={node.icon} className="ontology-document-icon" size={compact ? 40 : 18} />}
        <NodeSearchTitle id={node.id} label={node.label} compact={compact} />
    </>;
    return <header draggable={drag || undefined} data-canvas-drag-handle={drag || undefined} className={`ontology-card-header${compact ? " ontology-icon-card" : ""}${iconView ? " ontology-custom-icon-view" : ""}${drag ? " nodrag nopan" : ""}`} title={homeFrame ? `${node.label}\nHome frame: ${homeFrame}` : compact ? node.label : undefined}>
        {compact ? <div className="ontology-icon-caption">{heading}</div> : heading}
        <span className="ontology-card-actions nodrag nopan" onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}>
            {hasDocument && <button type="button" className="ontology-card-icon"
                title={openLabel} aria-label={openLabel}
                onClick={openOriginal}>
                <FileCode aria-hidden="true" />
            </button>}
            {view && mode === "card" && <button type="button" className="ontology-card-icon" title={error || "Open in tab"} aria-label="Open in tab"
                onClick={() => actions.openInTab(node.id)}>
                <SquareArrowOutUpRight aria-hidden="true" />
            </button>}
        </span>
        {error && <span className="ontology-card-action-error" role="alert">{error}</span>}
    </header>;
}
