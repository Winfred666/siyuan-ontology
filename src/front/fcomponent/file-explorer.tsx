import { useCallback, useEffect, useState } from "react";
import type { PrefabRenderMode } from "../../contracts/vault-graph";
import type { HostProps } from "../../contracts/host-capabilities";
import { usePrefabRead } from "./use-prefab-read";
import "./file-explorer.scss";

export function FileExplorerCard({ mode, host }: HostProps & { mode: PrefabRenderMode }) {
    const [path, setPath] = useState("/");
    const [input, setInput] = useState("");
    const [openError, setOpenError] = useState("");
    const read = useCallback(async (folder: string, signal: AbortSignal) => {
        signal.throwIfAborted();
        if (!folder.startsWith("/")) throw new Error("Enter an absolute folder path.");
        const path = "/" + folder.split("/").filter(Boolean).reduce<string[]>((parts, part) => {
            if (part === "..") parts.pop();
            else if (part !== ".") parts.push(part);
            return parts;
        }, []).join("/");
        const entries = await host.readDir(path);
        signal.throwIfAborted();
        return { path, parentPath: path.slice(0, path.lastIndexOf("/")) || "/", entries };
    }, [host]);
    const { data, loading, error, refresh } = usePrefabRead(path, read);
    useEffect(() => { if (data) setInput(data.path); }, [data]);
    const navigate = (next: string) => { setOpenError(""); setPath(next); };
    const open = async (target: string) => {
        setOpenError("");
        try {
            const error = await host.openPath(target);
            if (error) throw new Error(error);
        }
        catch (reason) { setOpenError(reason instanceof Error ? reason.message : String(reason)); }
    };
    const folders = data?.entries.filter(entry => entry.directory).length ?? 0;
    const files = (data?.entries.length ?? 0) - folders;
    return <section className={`okf-file-explorer${mode === "card" ? " okf-file-compact" : ""}`} aria-label="Local file browser" aria-busy={loading}>
        {mode === "tab" && <>
            <form className="okf-prefab-toolbar" onSubmit={event => {
                event.preventDefault();
                if (input.trim()) navigate(input.trim());
            }}>
                <input aria-label="Folder path" placeholder="Absolute folder path" value={input}
                    onChange={event => setInput(event.target.value)} />
                <button type="submit" disabled={!input.trim()}>Go</button>
            </form>
            <div className="okf-prefab-toolbar">
                <button type="button" disabled={!data || data.path === data.parentPath}
                    onClick={() => data && navigate(data.parentPath)}>Up</button>
                <button type="button" disabled={loading} onClick={refresh}>Refresh files</button>
                <button type="button" disabled={!data} onClick={() => { if (data) void open(data.path); }}>Open folder</button>
            </div>
        </>}
        {loading && <p role="status">Loading local files...</p>}
        {(error || openError) && <p role="alert">{error || openError}</p>}
        {data && <>
            <p className="okf-file-path" title={data.path}>{data.path}</p>
            <p className="okf-prefab-summary">{folders} {folders === 1 ? "folder" : "folders"} · {files} {files === 1 ? "file" : "files"}</p>
            <ul className="okf-file-entries">{(mode === "card" ? data.entries.slice(0, 4) : data.entries).map(entry =>
                <li key={entry.path}>
                    <span aria-hidden="true">{entry.directory ? "▸" : "·"}</span>
                    {mode === "tab" ? <button type="button" title={entry.path}
                        aria-label={`${entry.directory ? "Browse" : "Open"} ${entry.name}`}
                        onClick={() => entry.directory ? navigate(entry.path) : void open(entry.path)}>{entry.name}</button>
                        : <span>{entry.name}</span>}
                </li>)}
            </ul>
            {!data.entries.length && <p>This folder is empty.</p>}
            {mode === "card" && data.entries.length > 4 && <p>Open in tab to browse all entries.</p>}
        </>}
    </section>;
}
