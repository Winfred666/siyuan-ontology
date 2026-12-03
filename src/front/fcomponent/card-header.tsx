import { useEffect, useRef, useState } from "react";
import type { PrefabProps } from "./prefab-registry";
import { DocumentIcon } from "./document-icon";

export function CardHeader({ node, mode, actions, view = node.prefab?.type === "a2ui" }: Pick<PrefabProps, "node" | "mode" | "actions"> & { view?: boolean }) {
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
    return <header className="okf-card-header" ref={header}>
        <DocumentIcon nodeType={node.nodeType} />
        <strong title={node.label}>{node.label}</strong>
        <span className="okf-card-actions nodrag nopan" onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}>
            {hasDocument && <><button type="button" className="okf-card-icon"
                title="Open original document" aria-label="Open original document"
                onClick={() => { void openOriginal(); }}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z M14 2v6h6 M9 12l-3 3 3 3 M15 12l3 3-3 3" />
                </svg>
            </button>
            <button type="button" className="okf-card-icon" title={error || "Copy document link"} aria-label="Copy document link"
                onClick={() => {
                    void actions.copyNodeUri(node.id).then(() => setError(""), reason =>
                        setError(reason instanceof Error ? reason.message : String(reason)));
                }}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7L11.3 5 M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
                </svg>
            </button></>}
            {view && <button type="button" className="okf-card-icon" title={error || expandLabel} aria-label={expandLabel}
                onClick={() => { void expand(); }}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d={fullscreen ? "M8 3v5H3 M16 3v5h5 M8 21v-5H3 M16 21v-5h5"
                        : "M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5"} />
                </svg>
            </button>}
        </span>
        {error && <span className="okf-card-action-error" role="alert">{error}</span>}
    </header>;
}
