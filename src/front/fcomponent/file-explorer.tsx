import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { HostProps } from "../../contracts/host-capabilities";
import { readFileExplorerLocation, type FileExplorerLocation } from "./file-explorer-model";
import { RuntimeTree, runtimePath } from "./runtime-tree";
import { readFile } from "./runtime-files";
import { usePrefabRead } from "./use-prefab-read";
import "./file-explorer.scss";

function FilePreview({ host, runtime, cwd, path }: HostProps & { runtime: string; cwd: string; path: string }) {
    const read = useCallback(async (file: string, signal: AbortSignal) => {
        signal.throwIfAborted();
        const content = await readFile(host, runtime, cwd, file);
        signal.throwIfAborted();
        return content;
    }, [host, runtime, cwd]);
    const { data, error, loading } = usePrefabRead(path, read);
    return <>
        {loading && <p role="status">Loading file...</p>}
        {error && <p role="alert">{error}</p>}
        {data !== undefined && <pre aria-label="Read-only file contents">{data}</pre>}
    </>;
}

function FileExplorer({ host, runtime, cwd, path, selectedFile, lines }: HostProps & FileExplorerLocation) {
    const tree = useRef<HTMLDivElement>(null);
    const back = useRef<HTMLButtonElement>(null);
    const [selected, setSelected] = useState<string | null>(selectedFile);
    useEffect(() => { setSelected(selectedFile); }, [selectedFile, lines?.[0], lines?.[1]]);
    useEffect(() => {
        if (selected && !tree.current?.getClientRects().length) back.current?.focus({ preventScroll: true });
    }, [selected]);
    return <div className="okf-file-explorer" aria-label="Runtime file explorer">
        <div className="okf-file-panes" data-file-open={selected !== null}>
            <div className="okf-file-tree" ref={tree}>
                <RuntimeTree host={host} key={JSON.stringify([runtime, cwd, path])} runtime={runtime} cwd={cwd} path={path}
                    selected={selected} onOpen={file => setSelected(runtimePath(file))} />
            </div>
            {selected && <section className="okf-file-preview nodrag nopan nowheel" aria-label="File preview">
                <button ref={back} type="button" className="nodrag nopan" onClick={() => {
                    setSelected(null);
                    requestAnimationFrame(() => tree.current?.querySelector<HTMLElement>('[role="tree"]')?.focus({ preventScroll: true }));
                }}><ArrowLeft size={14} aria-hidden="true" /> Back to files</button>
                <h3 title={selected}>{selected}</h3>
                <FilePreview host={host} runtime={runtime} cwd={cwd} path={selected} />
            </section>}
        </div>
    </div>;
}

export function FileExplorerCard({ nodeId, host }: HostProps & { nodeId: string }) {
    const read = useCallback(async (id: string, signal: AbortSignal) => {
        signal.throwIfAborted();
        const location = await readFileExplorerLocation(host, id);
        signal.throwIfAborted();
        return location;
    }, [host]);
    const { data, error, loading } = usePrefabRead(nodeId, read);
    if (loading) return <p role="status">Loading file explorer...</p>;
    if (error) return <p role="alert">{error}</p>;
    return data && <FileExplorer host={host} {...data} />;
}
