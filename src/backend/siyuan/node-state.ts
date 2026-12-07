import type { createKernelRequest } from "./api";

export function createNodeState(request: ReturnType<typeof createKernelRequest>) {
    const STATE_ATTRIBUTE = "custom-ontology-state";
    const pending = new Map<string, Promise<unknown>>();

    function nodeRequest<T>(nodeId: string, action: () => Promise<T>): Promise<T> {
        if (!/^\d{14}-[a-z0-9]{7}$/i.test(nodeId)) return Promise.reject(new Error("A native document ID is required."));
        const request = (pending.get(nodeId) ?? Promise.resolve()).catch(() => {}).then(action);
        pending.set(nodeId, request);
        void request.finally(() => { if (pending.get(nodeId) === request) pending.delete(nodeId); }).catch(() => {});
        return request;
    }

    function getNodeState(nodeId: string): Promise<Record<string, unknown> | null> {
        return nodeRequest(nodeId, async () => {
            const attrs = await request<Record<string, string>>("/api/attr/getBlockAttrs", { id: nodeId });
            const raw = attrs[STATE_ATTRIBUTE];
            if (!raw) return null;
            let state: unknown;
            try { state = JSON.parse(raw); }
            catch { throw new Error("Saved view state is not valid JSON."); }
            if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("Saved view state must be an object.");
            return state as Record<string, unknown>;
        });
    }

    function setNodeState(nodeId: string, state: Record<string, unknown> | null): Promise<void> {
        return nodeRequest(nodeId, async () => {
            await request("/api/attr/setBlockAttrs", { id: nodeId, attrs: { [STATE_ATTRIBUTE]: state === null ? "" : JSON.stringify(state) } });
        });
    }
    return { getNodeState, setNodeState };
}
