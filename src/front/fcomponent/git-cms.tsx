import { useCallback, useEffect, useRef, useState } from "react";
import type { PrefabRenderMode } from "../../contracts/vault-graph";
import type { HostProps } from "../../contracts/host-capabilities";
import { git, readGit, diffGit, unstageGit, type GitFile } from "./git-cms-model";
import { ArrowDown, ArrowUp, Check, GitBranch, Minus, Plus, RefreshCw } from "lucide-react";
import { IconButton } from "./icon-button";
import { usePrefabRead } from "./use-prefab-read";

export function GitCmsCard({ nodeId, mode, host }: HostProps & { nodeId: string; mode: PrefabRenderMode }) {
    const read = useCallback((id: string, signal: AbortSignal) => readGit(host, id, signal), [host]);
    const { data, error: readError, loading, refresh } = usePrefabRead(nodeId, read);
    const [selected, setSelected] = useState<GitFile>();
    const [patch, setPatch] = useState("");
    const [diffError, setDiffError] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const pending = useRef(false);
    useEffect(() => {
        const controller = new AbortController();
        setPatch("");
        setDiffError("");
        if (selected) {
            void Promise.resolve().then(() => diffGit(host, nodeId, selected, controller.signal)).then(value => {
                if (!controller.signal.aborted) setPatch(value || "No textual diff.");
            }, reason => { if (!controller.signal.aborted) setDiffError(reason instanceof Error ? reason.message : String(reason)); });
        }
        return () => controller.abort();
    }, [nodeId, selected, host]);
    const mutate = async (action: () => Promise<unknown>, committed = false) => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError("");
        try {
            await action();
            if (committed) setMessage("");
            setSelected(undefined);
            refresh();
        } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
        finally { pending.current = false; setBusy(false); }
    };
    return <section className="okf-git-cms" aria-label="Git workspace" aria-busy={loading || busy}>
        {loading && <p role="status">Loading Git workspace...</p>}
        {(readError || error) && <p role="alert">{readError || error}</p>}
        {data && <>
            <p className="okf-prefab-summary"><strong><GitBranch size={14} aria-hidden="true" /> {data.branch}</strong><span>{data.files.length} changes</span></p>
            {mode === "tab" && <>
                <div className="okf-prefab-toolbar">
                    <IconButton label="Refresh Git" disabled={busy || loading} onClick={() => { setSelected(undefined); refresh(); }}><RefreshCw aria-hidden="true" /></IconButton>
                    <IconButton label="Pull" disabled={busy} onClick={() => { void mutate(() => git(host, nodeId, ["pull", "--ff-only"])); }}><ArrowDown aria-hidden="true" /></IconButton>
                    <IconButton label="Push" disabled={busy} onClick={() => { void mutate(() => git(host, nodeId, ["push"])); }}><ArrowUp aria-hidden="true" /></IconButton>
                </div>
                <form className="okf-prefab-toolbar" onSubmit={event => {
                    event.preventDefault();
                    if (message.trim() && data.files.some(file => file.staged)) void mutate(() => git(host, nodeId, ["commit", "-m", message]), true);
                }}>
                    <input aria-label="Commit message" placeholder="Commit message" value={message} disabled={busy}
                        onChange={event => setMessage(event.target.value)} />
                    <IconButton type="submit" label="Commit staged changes" disabled={busy || !message.trim() || !data.files.some(file => file.staged)}><Check aria-hidden="true" /></IconButton>
                </form>
                {data.files.length ? <ul className="okf-git-files">{data.files.map(file => <li key={`${file.staged}:${file.path}`}>
                    <button type="button" disabled={busy} aria-pressed={selected === file}
                        onClick={() => setSelected(file)} title={file.path}>
                        <code>{file.status}</code> {file.path} <small>{file.staged ? "Staged" : "Unstaged"}</small>
                    </button>
                    <IconButton disabled={busy}
                        label={`${file.staged ? "Unstage" : "Stage"} ${file.path}`}
                        onClick={() => { void mutate(() => file.staged ? unstageGit(host, nodeId, file) : git(host, nodeId, ["add", "--", file.path])); }}>
                        {file.staged ? <Minus aria-hidden="true" /> : <Plus aria-hidden="true" />}
                    </IconButton>
                </li>)}</ul> : <p>Working tree clean.</p>}
                {selected && <section className="okf-git-diff" aria-label="File diff">
                    <h4>{selected.path} · {selected.staged ? "Staged" : "Unstaged"}</h4>
                    {diffError ? <p role="alert">{diffError}</p> : patch ? <pre>{patch}</pre> : <p role="status">Loading diff...</p>}
                </section>}
                {!!data.commits?.length && <section aria-label="Commit history"><h4>History</h4><ul>
                    {data.commits.map(entry => <li key={entry.hash}><code title={entry.hash}>{entry.hash.slice(0, 8)}</code> {entry.message}</li>)}
                </ul></section>}
            </>}
        </>}
        {mode === "tab" && !data && !loading && <IconButton label="Retry Git" onClick={refresh}><RefreshCw aria-hidden="true" /></IconButton>}
    </section>;
}
