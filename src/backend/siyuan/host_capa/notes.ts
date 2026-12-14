import type { WriteBatch } from "../../../contracts/pending-batch";
import type { IStorage } from "siyuan/kernel";
import { checkMarkdownLinks, isAgentURI } from "../../../backend_core/host_capa/links";
import { enforceTextLimit, inspectAgentDOM, softLint } from "../../../backend_core/host_capa/text";
import type { createKernelRequest } from "../api";

export const BEFORE_AGENT = "custom-ontology-before-agent";
export const AGENT_URI = "custom-agent-uri";
export const NEW_BLOCK = "__NEW__";

type LeafWrite = Extract<WriteBatch["operations"][number], { action: "update" | "delete" }>;

export function agentURI(value: string) {
    if (!isAgentURI(value)) throw new Error("Supply the outer agent's real session, issue, thread or run URI as agent_uri.");
    return value;
}

export function nativeID(value: string) {
    if (!/^\d{14}-[a-z0-9]{7}$/.test(value)) throw new Error("A native block ID is required.");
    return value;
}

export function agentMarkdown(value: string) {
    if (/\{:[^\n]*\}|<\/?(?:div|iframe|script)\b/i.test(value)) throw new Error("Use Markdown content without native IAL/DOM or embedded executable HTML. Attributes are owned by the guarded writer.");
    checkMarkdownLinks(value.replace(/\r\n?/g, "\n"));
    return value;
}

export function createAgentNotes(request: ReturnType<typeof createKernelRequest>, storage: IStorage) {
    async function validateMarkdown(value: string) {
        const markdown = agentMarkdown(value);
        if (!markdown.trim()) return markdown;
        const settings = (await storage.list("")).some(entry => entry.name === "agent_lint")
            ? await (await storage.get("agent_lint")).json() as { maxTextChars?: number } : undefined;
        const limit = settings?.maxTextChars;
        const { html } = await request<{ html: string }>("/api/lute/md2html", { markdown });
        const dom = await request<string>("/api/lute/html2BlockDOM", { dom: html });
        enforceTextLimit([...inspectAgentDOM(dom).values()], limit && Number.isSafeInteger(limit) && limit > 0 ? limit : 200);
        return markdown;
    }

    const flush = () => request("/api/sqlite/flushTransaction", {});
    const attrs = (id: string) => request<Record<string, string>>("/api/attr/getBlockAttrs", { id: nativeID(id) });
    function readBlocks(ids: string[]) {
        return request<{ id: string; type: string; content: string }[]>("/api/query/sql", {
            stmt: `SELECT id, type, content FROM blocks WHERE id IN ('${ids.map(nativeID).join("','")}') LIMIT -1`,
        });
    }
    async function snapshot(id: string) {
        const result = await request<{ dom: string }>("/api/block/getBlockDOM", { id: nativeID(id) });
        if (typeof result?.dom !== "string") throw new Error("Native DOM inspection failed; no write performed.");
        return inspectAgentDOM(result.dom);
    }
    async function write(op: LeafWrite, agent_uri: string, saved: Record<string, string>) {
        const { id } = op;
        const markdown = op.action === "delete" ? "" : op.markdown;
        if (saved[BEFORE_AGENT] === NEW_BLOCK && !markdown.trim()) {
            await request("/api/block/deleteBlock", { id });
            return { deleted: true, warnings: [] };
        }
        await request("/api/block/updateBlock", { id, dataType: "markdown", data: markdown });
        try {
            await flush();
            const target = (await snapshot(id)).get(id);
            if (!target) throw new Error("Native write target not found.");
            const restored: Record<string, string> = { [AGENT_URI]: agent_uri };
            for (const [key, value] of Object.entries(saved)) {
                if (![BEFORE_AGENT, AGENT_URI, "id", "updated", "tabs-active-id"].includes(key)) restored[key] = value.replace(/\n/g, "_esc_newline_");
            }
            await request("/api/attr/setBlockAttrs", { id, attrs: restored });
            return { warnings: softLint([target], "block_limit" in op ? op.block_limit : undefined) };
        } catch (error) {
            throw new Error(`${error} Write committed; inspect live blocks before retrying.`);
        }
    }
    return { write, validateMarkdown, readBlocks, snapshot, flush, attrs };
}
