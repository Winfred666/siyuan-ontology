import type { HostCapabilities } from "../../contracts/host-capabilities";

export async function readPrefabTarget(host: HostCapabilities, id: string): Promise<Record<string, unknown>> {
    const markdown = await host.readDocument(id);
    const fence = /^(`{3,})json[ \t]*\r?\n([\s\S]*?)^\1[ \t]*$/im.exec(markdown ?? "");
    const target: unknown = JSON.parse(fence?.[2] || "{}");
    if (!target || typeof target !== "object" || Array.isArray(target)) throw new Error("Expected a JSON target in the document.");
    return target as Record<string, unknown>;
}
