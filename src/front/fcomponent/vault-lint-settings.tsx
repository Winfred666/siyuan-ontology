import { useState } from "react";
import type { VaultLintConfig } from "../../contracts/vault-lint";

interface Props {
    config: VaultLintConfig;
    onSave(config: VaultLintConfig): Promise<void>;
    onReset(): Promise<void>;
}

export function VaultLintSettings({ config, onSave, onReset }: Props) {
    const [script, setScript] = useState(config.script);
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    const persist = async (action: () => Promise<void>) => {
        setSaving(true);
        setError("");
        try { await action(); }
        catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
        finally { setSaving(false); }
    };
    return <section aria-label="Vault lint">
        <label><input type="checkbox" checked={config.enabled} disabled={saving}
            onChange={event => {
                const enabled = event.target.checked;
                void persist(() => onSave({ ...config, enabled }));
            }} /> Enable vault lint</label>
        <p>Checks this window&apos;s fetch calls to insertBlock, prependBlock, appendBlock, updateBlock and setBlockAttrs.
            Normal editor typing, other windows, external API callers and server writes are not gated.</p>
        <p>Trusted JavaScript, not a sandbox. Receives doc: {'{ id, body, nodeType, links }'}.
            Return {'{ status: "ok" | "warn" | "reject", message?: string }'}. Errors reject writes.</p>
        <label>Lint script<textarea aria-label="Lint script" value={script} rows={18} spellCheck={false}
            style={{ display: "block", width: "100%", fontFamily: "monospace" }} disabled={saving}
            onChange={event => setScript(event.target.value)} /></label>
        {/* TODO: Use the host's native CodeMirror 6 editor here later. */}
        <button type="button" disabled={saving || script === config.script}
            onClick={() => void persist(() => onSave({ ...config, script }))}>Save script</button>
        <button type="button" disabled={saving} onClick={() => void persist(onReset)}>Reset to default</button>
        {error && <p role="alert">{error}</p>}
    </section>;
}
