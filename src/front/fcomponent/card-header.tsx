import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { PrefabProps } from "./prefab-registry";
import { Folder, GitBranch, FileCode, Link, Maximize2, Minimize2, SquareArrowOutUpRight } from "lucide-react";
import { NodeSearchTitle } from "./canvas-search-text";
import { DocumentIconRenderer } from "./document-icon";
import { renderA2UIIcon } from "./a2ui-icon";
import { readA2UISurfaces, resolveData } from "./a2ui-model";
import catalog from "./a2ui-catalog.json";

export function CardHeader({ node, mode, actions, view = node.prefab?.type === "a2ui", compact = false, homeFrame }: Pick<PrefabProps, "node" | "mode" | "actions"> & { view?: boolean; compact?: boolean; homeFrame?: string }) {
    const DocumentIcon = useContext(DocumentIconRenderer);
    const payload = node.prefab?.type === "a2ui" ? node.prefab.payload : undefined;
    const icon = useMemo(() => {
        if (payload === undefined) return;
        try {
            const surfaces = readA2UISurfaces(payload);
            const [{ components, data, catalogId }] = surfaces;
            const root = components.get("root");
            if (surfaces.length !== 1 || !root || (root["@catalogId"] ?? catalogId) !== catalog.catalogId) return;
            if (root.component === "Git" || root.component === "FileExplorer") {
                const Icon = root.component === "Git" ? GitBranch : Folder;
                return <Icon size={compact ? 24 : 18} className="okf-document-icon" aria-hidden="true" />;
            }
            if (root.component !== "WebView") return;
            const value = root.icon;
            const name = value && typeof value === "object" && !Array.isArray(value) && "@path" in value && typeof value["@path"] === "string"
                ? resolveData(data, value["@path"]) : value;
            if (name === undefined || name === null || name === "") return;
            return renderA2UIIcon(name, compact ? 40 : 18, "okf-document-icon", "link");
        } catch { return undefined; }
    }, [payload, compact]);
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
    const openLabel = homeFrame === undefined ? "Open original document" : "Jump";
    const heading = <>
        {icon ?? <DocumentIcon icon={node.icon} className="okf-document-icon" size={compact ? 40 : 18} />}
        <NodeSearchTitle id={node.id} label={node.label} compact={compact} />
    </>;
    return <header className={`okf-card-header${compact ? " okf-icon-card" : ""}`} ref={header} title={homeFrame ? `${node.label}\nHome frame: ${homeFrame}` : compact ? node.label : undefined}>
        {compact ? <span className="okf-icon-caption">{heading}</span> : heading}
        <span className="okf-card-actions nodrag nopan" onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}>
            {hasDocument && <><button type="button" className="okf-card-icon"
                title={openLabel} aria-label={openLabel}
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
