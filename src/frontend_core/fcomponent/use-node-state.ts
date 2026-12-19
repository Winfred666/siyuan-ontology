import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { debounce } from "../fgeneral/debounce";
import type { HostCapabilities } from "../../contracts/host-capabilities";

export function useNodeState(nodeId: string, host: HostCapabilities, writable: boolean) {
    const [initial, setInitial] = useState<Record<string, unknown>>();
    const [error, setError] = useState("");
    const canSave = useRef(writable);
    canSave.current = writable;
    const save = useMemo(() => debounce((snapshot: Record<string, unknown>) => {
        if (canSave.current) return host.setNodeState(nodeId, snapshot);
    }), [nodeId, host]);
    useEffect(() => {
        let active = true;
        void host.getNodeState(nodeId).then(value => { if (active) setInitial(value ?? {}); },
            reason => { if (active) setError(String(reason)); });
        const flush = () => { void save.flush().catch(reason => { if (active) setError(String(reason)); }); };
        addEventListener("pagehide", flush);
        return () => { flush(); active = false; removeEventListener("pagehide", flush); };
    }, [nodeId, host, save]);
    const update = useCallback((snapshot: Record<string, unknown>) => {
        void save(snapshot).then(() => setError(""), reason => setError(String(reason)));
    }, [save]);
    return { initial, update, error };
}
