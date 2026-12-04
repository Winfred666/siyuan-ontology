import { useEffect, useRef, useState } from "react";
import type { PrefabProps } from "./prefab-registry";
import { FileCode, Link, Maximize2, Minimize2, SquareArrowOutUpRight } from "lucide-react";
import { DocumentIcon } from "./document-icon";

export function CardHeader({ node, mode, actions, view = node.prefab?.type === "a2ui", compact = false }: Pick<PrefabProps, "node" | "mode" | "actions"> & { view?: boolean; compact?: boolean }) {
    const header = useRef<HTMLElement>(null);
    const [fullscreen, setFullscreen] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        if (!view || mode !== "tab" || !header.current) return;
        const element = header.current;
        const doc = element.ownerDocument;
        const changed = () => setFullscreen(!!doc.fullscreenElement?.contains(element));
        changed();
        doc.addEventListener("fullscreenchange", changed);
        return () => doc.removeEventListener("fullscreenchange", changed);
    }, [mode, view]);
    const hasDocument = node.hasDocument !== false;
    const expandLabel = mode === "card" ? "Open in tab" : fullscreen ? "Exit fullscreen" : "Fullscreen";
    const expand = async () => {
        if (mode === "card") { actions.openInTab(node.id); return; }
        const view = header.current?.closest<HTMLElement>(".okf-card-view");
        if (!view) return;
        try {
            if (view.ownerDocument.fullscreenElement) await view.ownerDocument.exitFullscreen();
            else await view.requestFullscreen();
            setError("");
        } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    };
    const openOriginal = async () => {
        try {
            const element = header.current;
            if (element?.ownerDocument.fullscreenElement?.contains(element)) await element.ownerDocument.exitFullscreen();
            actions.openNode(node.id);
            setError("");
        } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    };
    return <header className={`okf-card-header${compact ? " okf-icon-card" : ""}`} ref={header} title={compact ? node.label : undefined}>
        <DocumentIcon nodeType={node.prefab?.type ?? node.nodeType} className="okf-document-icon" size={compact ? 40 : 18} />
        {!compact && <strong title={node.label}>{node.label}</strong>}
        <span className="okf-card-actions nodrag nopan" onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}>
            {hasDocument && <><button type="button" className="okf-card-icon"
                title="Open original document" aria-label="Open original document"
                onClick={() => { void openOriginal(); }}>
                <FileCode aria-hidden="true" />
            </button>
            <button type="button" className="okf-card-icon" title={error || "Copy document link"} aria-label="Copy document link"
                onClick={() => {
                    void actions.copyNodeUri(node.id).then(() => setError(""), reason =>
                        setError(reason instanceof Error ? reason.message : String(reason)));
                }}>
                <Link aria-hidden="true" />
            </button></>}
            {view && <button type="button" className="okf-card-icon" title={error || expandLabel} aria-label={expandLabel}
                onClick={() => { void expand(); }}>
                {mode === "card" ? <SquareArrowOutUpRight aria-hidden="true" /> : fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
            </button>}
        </span>
        {error && <span className="okf-card-action-error" role="alert">{error}</span>}
    </header>;
}
