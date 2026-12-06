import { useContext, useState } from "react";
import type { PrefabProps } from "./prefab-registry";
import { FileCode, Link, SquareArrowOutUpRight } from "lucide-react";
import { NodeSearchTitle } from "./canvas-search-text";
import { DocumentIconRenderer } from "./document-icon";
import { DocumentLinkDrag } from "./document-link-drag";
export function CardHeader({ node, mode, actions, view = node.prefab?.type === "openui", compact = false, homeFrame }: Pick<PrefabProps, "node" | "mode" | "actions"> & { view?: boolean; compact?: boolean; homeFrame?: string }) {
    const DocumentIcon = useContext(DocumentIconRenderer);
    const dragDocumentLink = useContext(DocumentLinkDrag);
    const [error, setError] = useState("");
    const hasDocument = node.hasDocument !== false;
    const openOriginal = () => {
        try {
            actions.openNode(node.id);
            setError("");
        } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    };
    const openLabel = homeFrame === undefined ? "Open original document" : "Jump";
    const heading = <>
        <DocumentIcon icon={node.icon} className="okf-document-icon" size={compact ? 40 : 18} />
        <NodeSearchTitle id={node.id} label={node.label} compact={compact} />
    </>;
    return <header className={`okf-card-header${compact ? " okf-icon-card" : ""}`} title={homeFrame ? `${node.label}\nHome frame: ${homeFrame}` : compact ? node.label : undefined}>
        {compact ? <span className="okf-icon-caption">{heading}</span> : heading}
        <span className="okf-card-actions nodrag nopan" onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}>
            {hasDocument && <><button type="button" className="okf-card-icon"
                title={openLabel} aria-label={openLabel}
                onClick={openOriginal}>
                <FileCode aria-hidden="true" />
            </button>
            <button type="button" className="okf-card-icon" title={error || "Copy document link"} aria-label="Copy document link"
                draggable={!!dragDocumentLink} onDragStart={event => {
                    event.stopPropagation();
                    if (dragDocumentLink) dragDocumentLink([node.id], event.dataTransfer);
                    else event.preventDefault();
                }}
                onClick={() => {
                    void actions.copyNodeUri(node.id).then(() => setError(""), reason =>
                        setError(reason instanceof Error ? reason.message : String(reason)));
                }}>
                <Link aria-hidden="true" />
            </button></>}
            {view && mode === "card" && <button type="button" className="okf-card-icon" title={error || "Open in tab"} aria-label="Open in tab"
                onClick={() => actions.openInTab(node.id)}>
                <SquareArrowOutUpRight aria-hidden="true" />
            </button>}
        </span>
        {error && <span className="okf-card-action-error" role="alert">{error}</span>}
    </header>;
}
