import { useState } from "react";
import { FileCode, Eye, SquareArrowOutUpRight } from "lucide-react";
import { IconButton } from "./icon-button";
import { A2UIContent } from "./a2ui-card";
import { A2UIError } from "./a2ui-error";
import type { PrefabProps } from "./prefab-registry";

export function A2UIInline({ nodeId, content, setContent, host, WebPortal, writable, openInTab }: Pick<PrefabProps, "host" | "WebPortal"> & {
    nodeId: string; content: string; setContent: (content: string) => boolean; writable: boolean; openInTab: (id: string) => void;
}) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(content);
    const [error, setError] = useState("");
    const apply = () => {
        const saved = draft === content || setContent(draft);
        setError(saved ? "" : "Could not save A2UI block. Make sure the document is editable and doesn't contain a standalone ;;; line.");
        if (saved) setEditing(false);
        return saved;
    };
    return <div className="okf-a2ui-card okf-a2ui-inline" onKeyDownCapture={event => {
        if (!editing) return;
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); apply(); }
        if (event.key === "Escape") { event.preventDefault(); setDraft(content); setError(""); setEditing(false); }
    }}>
        <div className="okf-a2ui-actions nodrag nopan nowheel">
            <IconButton label={editing ? "Apply and preview" : "Edit source"} aria-pressed={editing}
                onClick={() => { if (editing) apply(); else setEditing(true); }}>
                {editing ? <Eye aria-hidden="true" /> : <FileCode aria-hidden="true" />}
            </IconButton>
            <IconButton label={editing ? "Apply and open in tab" : "Open in tab"} onClick={() => { if (!editing || apply()) openInTab(nodeId); }}><SquareArrowOutUpRight aria-hidden="true" /></IconButton>
        </div>
        {error && <A2UIError error={error} />}
        {editing ? <div className="okf-a2ui-source-editor">
            <pre aria-hidden="true">{draft.split(/\r\n|\r|\n/).map((_, index) => index + 1).join("\n")}</pre>
            <textarea aria-label="A2UI source" value={draft} readOnly={!writable} autoFocus spellCheck={false} wrap="off"
                onChange={event => { setDraft(event.currentTarget.value); setError(""); }}
                onScroll={event => { event.currentTarget.previousElementSibling!.scrollTop = event.currentTarget.scrollTop; }} />
        </div> : <A2UIContent node={{ id: nodeId, label: "A2UI", prefab: { type: "a2ui", payload: content } }}
            mode="tab" host={host} WebPortal={WebPortal} interactive={writable} />}
    </div>;
}
