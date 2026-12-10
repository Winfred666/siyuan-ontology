import { useEffect, useState } from "react";
import { setupRequest } from "./setup-api";
import { findStarterPackage, installStarterPackage, readStarterResource } from "./starter-package";

export function StarterPackage({ signal, open }: { signal: AbortSignal; open: (id: string) => void }) {
    const [notebooks, setNotebooks] = useState<{ id: string; name: string }[]>([]);
    const [notebook, setNotebook] = useState("");
    const [archive, setArchive] = useState<Blob | null>(null);
    const [message, setMessage] = useState("Checking starter package…");
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        void Promise.all([
            setupRequest<{ notebooks: { id: string; name: string; closed: boolean }[] }>("/api/notebook/lsNotebooks", {}, signal),
            readStarterResource(signal),
        ]).then(([result, resource]) => {
            if (signal.aborted) return;
            setNotebooks(result.notebooks.filter(item => !item.closed));
            setArchive(resource);
            setMessage(resource ? "Starter package: index, meta, resource and work/siyuan-ontology." : "Starter package is not included in this installation.");
        }).catch(() => { if (!signal.aborted) setMessage("Could not check starter package. Reopen Setup to retry."); });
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
            if (!signal.aborted) setMessage(error instanceof Error ? error.message : "Starter load failed.");
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    };

    return <div>
        <p role="status">{message}</p>
        <label>Destination notebook <select className="b3-select" value={notebook} disabled={busy || confirming}
            onChange={event => setNotebook(event.target.value)}>
            <option value="">Select a notebook</option>
            {notebooks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {confirming && <p>Import the starter package into {notebooks.find(item => item.id === notebook)?.name}? Existing notes will not be replaced.</p>}
        <button type="button" className="b3-button b3-button--outline" disabled={!notebook || busy}
            onClick={() => void load()}>{confirming ? "Confirm import" : "Install / open starter"}</button>
        {confirming && <button type="button" className="b3-button b3-button--outline" disabled={busy}
            onClick={() => setConfirming(false)}>Cancel</button>}
    </div>;
}
