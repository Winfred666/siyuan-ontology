import type { WriteBatch } from "../../../contracts/pending-batch";
import type { IStorage } from "siyuan/kernel";
import { checkMarkdownLinks, isAgentURI } from "../../../backend_core/host_capa/links";
import { enforceTextLimit, inspectAgentDOM, softLint } from "../../../backend_core/host_capa/text";
import type { createKernelRequest } from "../api";

export const BEFORE_AGENT = "custom-ontology-before-agent";
export const AGENT_URI = "custom-agent-uri";
export const NEW_BLOCK = "__NEW__";
export const DELETE_BLOCK = "__DELETE__";

type NoteWrite = Exclude<WriteBatch["operations"][number], { action: "move_document" | "delete_document" | "create_node" }> & { id: string; agent_uri: string };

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
            stmt: `SELECT id, type, content FROM blocks WHERE id IN ('${ids.map(nativeID).join("','")}')`,
        });
    }
    async function snapshot(id: string) {
        const result = await request<{ dom: string }>("/api/block/getBlockDOM", { id: nativeID(id) });
        if (typeof result?.dom !== "string") throw new Error("Native DOM inspection failed; no write performed.");
        return inspectAgentDOM(result.dom);
    }
    async function created(ids: string[], uri: string) {
        for (const id of ids) await request("/api/attr/setBlockAttrs", { id, attrs: { [BEFORE_AGENT]: NEW_BLOCK, [AGENT_URI]: uri } });
    }
    async function write(op: NoteWrite) {
        const { id, agent_uri, action } = op;
        const { rootID } = await request<{ rootID: string }>("/api/block/getBlockInfo", { id });
        const before = await snapshot(rootID);
        const replacing = action === "update" || action === "delete";
        if (replacing && (!before.has(id) || [...before.values()].some(block => block.parent === id))) {
            throw new Error("Edit individual leaf blocks; document/container replacement would lose review baselines.");
        }
        const saved = replacing ? await attrs(id) : {};
        const markdown = action === "delete" ? "" : op.markdown;
        if (saved[BEFORE_AGENT] === NEW_BLOCK && !markdown.trim()) {
            await request("/api/block/deleteBlock", { id });
            return { deleted: [id], tagged: [], warnings: [], staging: {} };
        }
        const route = action === "delete" ? "update" : action;
        const placement = "parentID" in op ? { parentID: id } : "previousID" in op ? { previousID: id } : { id };
        await request(`/api/block/${route}Block`, { ...placement, dataType: "markdown", data: markdown });
        try {
            await flush();
            const after = await snapshot(rootID);
            const touched = [...after.values()].filter(block => !before.has(block.id) || replacing && block.id === id);
            if (!touched.length || replacing && !after.has(id)) throw new Error("Native write target not found.");
            const tagged = touched.map(block => block.id);
            const added = tagged.filter(block => !before.has(block));
            const staging: Record<string, string> = Object.fromEntries(added.map(block => [block, NEW_BLOCK]));
            if (replacing) {
                const restored: Record<string, string> = { [AGENT_URI]: agent_uri };
                for (const [key, value] of Object.entries(saved)) {
                    if (![BEFORE_AGENT, AGENT_URI, "id", "updated", "tabs-active-id"].includes(key)) restored[key] = value.replace(/\n/g, "_esc_newline_");
                }
                await request("/api/attr/setBlockAttrs", { id, attrs: restored });
                if (saved[BEFORE_AGENT] === NEW_BLOCK) staging[id] = NEW_BLOCK;
                else if (!markdown.trim()) staging[id] = DELETE_BLOCK;
            }
            await created(added, agent_uri);
            return { tagged, staging, warnings: softLint(touched, "block_limit" in op ? op.block_limit : undefined) };
        } catch (error) {
            return { tagged: [], staging: {}, warnings: [], error: String(error), guidance: "Write committed; inspect live blocks before retrying." };
        }
    }
    return { write, created, validateMarkdown, readBlocks, snapshot, flush, attrs };
}
