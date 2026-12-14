import { useEffect, useState } from "react";
import { findStarterPackage, installStarterPackage, readStarterResource } from "./starter-package";

export function StarterPackage({ notebooks, signal, open }: { notebooks: { id: string; name: string }[]; signal: AbortSignal; open: (id: string) => void }) {
    const [notebook, setNotebook] = useState("");
    const [archive, setArchive] = useState<Blob | null>();
    const [message, setMessage] = useState("");
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        void readStarterResource(signal).then(resource => {
            if (signal.aborted) return;
            setArchive(resource);
            if (!resource) setMessage("Guidance documents unavailable for import.");
        }).catch(() => { if (!signal.aborted) setMessage("Could not check guidance documents. Reopen Setup to retry."); });
    }, [signal]);

    const load = async () => {
        setBusy(true);
        try {
            let id = await findStarterPackage(notebook, signal);
            if (!id && archive) {
                if (!confirming) { setConfirming(true); return; }
                id = await installStarterPackage(notebook, archive, signal);
            }
            if (id && !signal.aborted) open(id);
        } catch (error) {
            if (!signal.aborted) setMessage(error instanceof Error ? error.message : "Could not open guidance documents.");
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    };

    return <div className="ontology-setup__starter">
        {message && <p role="alert">{message}</p>}
        <select aria-label="Destination notebook" className="b3-select" value={notebook} disabled={busy}
            onChange={event => { setNotebook(event.target.value); setConfirming(false); }}>
            <option value="">Select a notebook</option>
            {notebooks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button type="button" className="b3-button b3-button--outline" disabled={!notebook || busy || archive === undefined}
            onClick={() => void load()}>{confirming ? "Confirm import" : archive ? "Import/Open" : "Open"}</button>
    </div>;
}
