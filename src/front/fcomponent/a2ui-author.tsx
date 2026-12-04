import { useEffect, useMemo, useRef, useState } from "react";
import { A2UICard } from "./a2ui-card";
import { CardHeader } from "./card-header";
import { payloadText, selectSurface, type SavedA2UI } from "./a2ui-draft";
import { readA2UISurfaces } from "./a2ui-model";
import type { PrefabProps } from "./prefab-registry";
import "./a2ui-author.scss";

export function A2UIAuthor(props: PrefabProps) {
    const { node, actions } = props;
    const initial = payloadText(node.prefab?.payload ?? "");
    const [source, setSource] = useState(initial);
    const [base, setBase] = useState(node.hasDocument === false ? undefined : initial);
    const [target, setTarget] = useState<SavedA2UI>();
    const [created, setCreated] = useState<{ id: string; payload: string }>();
    const [mode, setMode] = useState<"code" | "preview">("preview");
    const [surfaceId, setSurfaceId] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const busy = useRef(false);
    const dirty = base === undefined || source !== base;
    const authoring = actions.a2ui;
    useEffect(() => {
        if (!authoring || node.hasDocument === false) return;
        let active = true;
        void authoring.load(node.id).then(saved => {
            if (!active) return;
            setTarget(saved);
            setBase(saved.payload);
            setSource(current => current === initial ? saved.payload : current);
        }, reason => { if (active) setError(String(reason instanceof Error ? reason.message : reason)); });
        return () => { active = false; };
    }, [authoring, node.id, node.hasDocument]);
    const parsed = useMemo(() => {
        try {
            const surfaces = readA2UISurfaces(source);
            const selected = surfaces.some(surface => surface.id === surfaceId) ? surfaceId : surfaces[0].id;
            return { surfaces, selected, payload: selectSurface(source, selected) };
        } catch (reason) { return { error: reason instanceof Error ? reason.message : String(reason) }; }
    }, [source, surfaceId]);
    const save = async () => {
        if (!authoring || busy.current || parsed.error) return;
        busy.current = true;
        setSaving(true);
        try {
            if (node.hasDocument !== false && !target) throw new Error("Original payload unavailable. Draft retained.");
            const submitted = source;
            let destination = target;
            if (!destination && created) {
                destination = await authoring.load(created.id);
                if (destination.payload.trim() !== created.payload.trim()) throw new Error("Created payload changed. Draft retained.");
            }
            const saved = await authoring.save(submitted, destination, node.parentId, id => setCreated({ id, payload: submitted }));
            setTarget(saved);
            await actions.finishDraft?.(node.id, saved.id);
            setBase(submitted);
            setError("");
        } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
        finally { busy.current = false; setSaving(false); }
    };
    return <div className="okf-a2ui-author">
        <CardHeader node={node} mode={props.mode} actions={actions} view={node.hasDocument !== false} />
        <div className="okf-a2ui-toolbar nodrag nopan nowheel" onClick={event => event.stopPropagation()}>
            <button type="button" aria-pressed={mode === "code"} onClick={() => setMode("code")}>Code</button>
            <button type="button" aria-pressed={mode === "preview"} onClick={() => setMode("preview")}>Preview</button>
            {!!parsed.surfaces && parsed.surfaces.length > 1 && <select aria-label="A2UI surface" value={parsed.selected}
                onChange={event => setSurfaceId(event.target.value)}>
                {parsed.surfaces.map(surface => <option key={surface.id} value={surface.id}>{surface.id}</option>)}
            </select>}
            <span role="status">{dirty ? "Unsaved draft" : "Saved"}</span>
            <button type="button" disabled={!authoring || !dirty || saving || !!parsed.error}
                onClick={() => { void save(); }}>{saving ? "Saving…" : "Save"}</button>
        </div>
        {(error || parsed.error) && <div className="okf-a2ui-author-error nodrag" role="alert">{error || parsed.error}</div>}
        {mode === "code" ? <textarea className="okf-a2ui-code nodrag nopan nowheel" aria-label="A2UI code" spellCheck={false}
            value={source} readOnly={saving} onChange={event => setSource(event.target.value)} />
            : parsed.payload && <div className="okf-a2ui-preview"><A2UICard {...props}
                node={{ ...node, prefab: { type: "a2ui", payload: parsed.payload } }}
                interactive={node.hasDocument !== false && (props.interactive ?? props.mode === "tab")} /></div>}
    </div>;
}
