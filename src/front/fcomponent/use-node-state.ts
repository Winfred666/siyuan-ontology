import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { A2UIValue } from "../../contracts/a2ui";
import { debounce } from "../fgeneral/debounce";
import { writeData } from "./a2ui-model";
import { mergeNodeState, persistNodeState, restoreNodeState, type NodeModel } from "./a2ui-state-model";

export function useNodeState(nodeId: string,
    loadState: (nodeId: string) => Promise<Record<string, unknown> | null>,
    saveState: (nodeId: string, state: Record<string, unknown> | null) => Promise<void>) {
    const [view, setView] = useState<{ value: NodeModel | null; error: string }>({ value: null, error: "" });
    const latest = useRef<NodeModel | null>(null);
    const active = useRef(false);
    const loadEpoch = useRef(0);
    const failure = useCallback((error: unknown) => {
        if (active.current) setView(previous => ({ ...previous, error: error instanceof Error ? error.message : String(error) }));
    }, []);
    const save = useMemo(() => debounce((value: NodeModel) => saveState(nodeId, persistNodeState(value))), [nodeId, saveState]);
    const flush = useCallback(() => { void save.flush().catch(failure); }, [save, failure]);
    const load = useCallback(async () => {
        const generation = ++loadEpoch.current;
        setView({ value: null, error: "" });
        try {
            const value = restoreNodeState(await loadState(nodeId));
            if (!active.current || generation !== loadEpoch.current) return;
            latest.current = value;
            setView({ value, error: "" });
        } catch (error) { if (generation === loadEpoch.current) failure(error); }
    }, [nodeId, loadState, failure]);
    useEffect(() => {
        active.current = true;
        void load();
        const pageHide = () => flush();
        addEventListener("pagehide", pageHide);
        return () => {
            flush();
            active.current = false;
            loadEpoch.current++;
            removeEventListener("pagehide", pageHide);
        };
    }, [load, flush]);
    const write = (path: string, value: A2UIValue, defaults: A2UIValue) => {
        if (latest.current === null) return;
        const next = writeData(mergeNodeState(defaults, latest.current), path, value) as NodeModel;
        latest.current = next;
        setView(previous => ({ ...previous, value: next }));
        void save(next).then(() => {
            if (active.current) setView(previous => ({ ...previous, error: "" }));
        }, failure);
    };
    return { ...view, write, retry: load };
}
