import { useRef, useState } from "react";
import type { BuiltinPrefabMetadata } from "../../contracts/vault-graph";
import "./builtin-prefabs.scss";
import { Trash2 } from "lucide-react";
import { DocumentIcon } from "./document-icon";
import { IconButton } from "./icon-button";

export const DEFAULT_BUILTIN_PREFABS: readonly BuiltinPrefabMetadata[] = [
    { id: "document", label: "Document", required: true, enabled: true },
    { id: "git_cms", label: "Git CMS", required: false, enabled: true },
    { id: "fleet_stats", label: "Fleet statistics", required: false, enabled: true },
    { id: "file_explorer", label: "File explorer", required: false, enabled: true },
];

export interface PrefabManagerProps {
    prefabs: readonly BuiltinPrefabMetadata[];
    onEnabledChange: (id: BuiltinPrefabMetadata["id"], enabled: boolean) => Promise<void>;
    onUninstall: (id: BuiltinPrefabMetadata["id"]) => Promise<void>;
}

export function PrefabManager({ prefabs, onEnabledChange, onUninstall }: PrefabManagerProps) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const pending = useRef(false);
    const rows = [DEFAULT_BUILTIN_PREFABS[0], ...prefabs.filter(prefab => prefab.id !== "document")];
    const change = async (action: () => Promise<void>) => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        try { await action(); }
        catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
        finally { pending.current = false; setBusy(false); }
    };
    return <section className="okf-prefab-manager" aria-label="Prefab management" aria-busy={busy}>
        <h3>Built-in prefabs</h3>
        <p>Disabled or uninstalled prefabs use the document card. Documents stay in your vault.</p>
        {rows.map(prefab => <div key={prefab.id} className="okf-prefab-row">
            <label><input type="checkbox" checked={prefab.required || prefab.enabled}
                disabled={prefab.required || busy}
                onChange={event => { void change(() => onEnabledChange(prefab.id, event.target.checked)); }} />
                <DocumentIcon nodeType={prefab.id} />{prefab.label}</label>
            {prefab.required ? <span>Required · always on</span> : <IconButton disabled={busy} label={`Uninstall ${prefab.label}`}
                onClick={() => { void change(() => onUninstall(prefab.id)); }}><Trash2 aria-hidden="true" /></IconButton>}
        </div>)}
        {error && <p role="alert">{error}</p>}
    </section>;
}
