import { useState } from "react";
import { FileCode, Eye, SquareArrowOutUpRight } from "lucide-react";
import { IconButton } from "./icon-button";
import { OpenUIContent } from "./openui-card";
import { ViewError } from "./view-error";
import type { HostProps } from "./runtime-host";

export function OpenUIInline({ nodeId, blockId, content, setContent, host, interactive, writable, openInTab }: HostProps & {
    nodeId: string; blockId: string; content: string; setContent: (content: string) => boolean;
    interactive: boolean; writable: boolean; openInTab: (id: string) => void;
}) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(content);
    const [error, setError] = useState("");
    const apply = () => {
        if (!writable) return false;
        const saved = draft === content || setContent(draft);
        setError(saved ? "" : "Could not save OpenUI block. Make sure the document is editable and doesn't contain a standalone ;;; line.");
        if (saved) setEditing(false);
        return saved;
    };
    return <div className="ontology-openui-card ontology-openui-inline" onKeyDownCapture={event => {
        if (!editing) return;
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); apply(); }
        if (event.key === "Escape") { event.preventDefault(); setDraft(content); setError(""); setEditing(false); }
    }}>
        <div className="ontology-openui-actions nodrag nopan nowheel">
            <IconButton label={editing ? "Apply and preview" : "Edit source"} aria-pressed={editing} disabled={!writable}
                onClick={() => { if (editing) apply(); else setEditing(true); }}>
                {editing ? <Eye aria-hidden="true" /> : <FileCode aria-hidden="true" />}
            </IconButton>
            <IconButton label={editing ? "Apply and open in tab" : "Open in tab"} disabled={editing ? !writable : !interactive}
                onClick={() => { if (!editing || apply()) openInTab(nodeId); }}><SquareArrowOutUpRight aria-hidden="true" /></IconButton>
        </div>
        {error && <ViewError error={error} />}
        {editing ? <div className="ontology-openui-source-editor">
            <pre aria-hidden="true">{draft.split(/\r\n|\r|\n/).map((_, index) => index + 1).join("\n")}</pre>
            <textarea aria-label="OpenUI source" value={draft} readOnly={!writable} autoFocus spellCheck={false} wrap="off"
                onChange={event => { setDraft(event.currentTarget.value); setError(""); }}
                onScroll={event => { event.currentTarget.previousElementSibling!.scrollTop = event.currentTarget.scrollTop; }} />
        </div> : <OpenUIContent node={{ id: nodeId, label: "OpenUI", prefab: { type: "openui", source: content, blockId } }}
            mode="tab" host={host} interactive={interactive} writable={writable} />}
    </div>;
}
