const STATE_ATTRIBUTE = "custom-ontology-a2ui-state";
const pending = new Map<string, Promise<unknown>>();

function nodeRequest<T>(nodeId: string, action: () => Promise<T>): Promise<T> {
    if (!/^\d{14}-[a-z0-9]{7}$/i.test(nodeId)) return Promise.reject(new Error("A native document ID is required."));
    const request = (pending.get(nodeId) ?? Promise.resolve()).catch(() => {}).then(action);
    pending.set(nodeId, request);
    void request.finally(() => { if (pending.get(nodeId) === request) pending.delete(nodeId); }).catch(() => {});
    return request;
}

async function attributes<T>(route: "getBlockAttrs" | "setBlockAttrs", body: object): Promise<T> {
    const payload = JSON.stringify(body);
    const response = await fetch(`/api/attr/${route}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: payload,
        keepalive: route === "setBlockAttrs" && new TextEncoder().encode(payload).length < 65536,
    });
    if (!response.ok) throw new Error(`Could not ${route} (HTTP ${response.status}).`);
    const result = await response.json() as { code: number; msg?: string; data: T };
    if (result.code !== 0) throw new Error(result.msg || `Could not ${route}.`);
    return result.data;
}

export function getNodeState(nodeId: string): Promise<Record<string, unknown> | null> {
    return nodeRequest(nodeId, async () => {
        const attrs = await attributes<Record<string, string>>("getBlockAttrs", { id: nodeId });
        const raw = attrs[STATE_ATTRIBUTE];
        if (!raw) return null;
        let state: unknown;
        try { state = JSON.parse(raw); }
        catch { throw new Error("Saved view state is not valid JSON. Reset the card to clear it."); }
        if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("Saved view state must be an object. Reset the card to clear it.");
        return state as Record<string, unknown>;
    });
}

export function setNodeState(nodeId: string, state: Record<string, unknown> | null): Promise<void> {
    return nodeRequest(nodeId, async () => {
        await attributes("setBlockAttrs", { id: nodeId, attrs: { [STATE_ATTRIBUTE]: state === null ? "" : JSON.stringify(state) } });
    });
}
