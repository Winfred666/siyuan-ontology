import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { A2UIValue } from "../../contracts/a2ui";
import { debounce } from "../fgeneral/debounce";
import { writeData } from "./a2ui-model";
import { mergeNodeState, persistNodeState, restoreNodeState, type NodeModel } from "./a2ui-state-model";

export function useNodeState(nodeId: string,
    loadState: (nodeId: string) => Promise<Record<string, unknown> | null>,
    saveState: (nodeId: string, state: Record<string, unknown> | null) => Promise<void>) {
    const [view, setView] = useState<{ value: NodeModel | null; error: string; resetting: boolean }>({ value: null, error: "", resetting: false });
    const latest = useRef<NodeModel | null>(null);
    const active = useRef(false);
    const loadEpoch = useRef(0);
    const saveEpoch = useRef(0);
    const failure = useCallback((error: unknown) => {
        if (active.current) setView(previous => ({ ...previous, error: error instanceof Error ? error.message : String(error) }));
    }, []);
    const save = useMemo(() => debounce(async (value: NodeModel, generation: number) => {
        if (generation === saveEpoch.current) await saveState(nodeId, persistNodeState(value));
    }), [nodeId, saveState]);
    const flush = useCallback(() => { void save.flush().catch(failure); }, [save, failure]);
    const load = useCallback(async () => {
        const generation = ++loadEpoch.current;
        setView({ value: null, error: "", resetting: false });
        try {
            const value = restoreNodeState(await loadState(nodeId));
            if (!active.current || generation !== loadEpoch.current) return;
            latest.current = value;
            setView({ value, error: "", resetting: false });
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
        const generation = saveEpoch.current;
        void save(next, generation).then(() => {
            if (active.current && generation === saveEpoch.current) setView(previous => ({ ...previous, error: "" }));
        }, error => { if (generation === saveEpoch.current) failure(error); });
    };
    const reset = async () => {
        loadEpoch.current++;
        saveEpoch.current++;
        const previous = latest.current;
        latest.current = null;
        setView({ value: null, error: "", resetting: true });
        try {
            await save.flush().catch(() => {});
            await saveState(nodeId, null);
            if (!active.current) return;
            latest.current = {};
            setView({ value: {}, error: "", resetting: false });
        } catch (error) {
            if (!active.current) return;
            latest.current = previous;
            setView({ value: previous, error: error instanceof Error ? error.message : String(error), resetting: false });
        }
    };
    return { ...view, write, reset, retry: load };
}
