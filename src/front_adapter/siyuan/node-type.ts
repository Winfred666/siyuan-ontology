async function attributes<T>(route: "getBlockAttrs" | "setBlockAttrs", body: object): Promise<T> {
    const response = await fetch(`/api/attr/${route}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Could not ${route} (HTTP ${response.status}).`);
    const result = await response.json() as { code: number; msg: string; data: T };
    if (result.code !== 0) throw new Error(result.msg || `Could not ${route}.`);
    return result.data;
}

export async function readNodeType(id: string): Promise<string | undefined> {
    const attrs = await attributes<Record<string, string>>("getBlockAttrs", { id });
    return attrs["custom-ontology-type"] || undefined;
}

export async function writeNodeType(id: string, nodeType: string): Promise<void> {
    await attributes("setBlockAttrs", { id, attrs: { "custom-ontology-type": nodeType.trim() } });
}
