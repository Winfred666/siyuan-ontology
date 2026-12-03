import { useCallback, useEffect, useState } from "react";

export function usePrefabRead<T>(nodeId: string, read?: (id: string, signal: AbortSignal) => Promise<T>) {
    const [data, setData] = useState<T>();
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(Boolean(read));
    const [revision, setRevision] = useState(0);
    const refresh = useCallback(() => setRevision(value => value + 1), []);
    useEffect(() => {
        const controller = new AbortController();
        setData(undefined);
        setError("");
        setLoading(Boolean(read));
        if (read) {
            void Promise.resolve().then(() => read(nodeId, controller.signal)).then(value => {
                if (!controller.signal.aborted) setData(value);
            }, reason => {
                if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
            }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
        }
        return () => controller.abort();
    }, [nodeId, read, revision]);
    return { data, error, loading, refresh };
}
