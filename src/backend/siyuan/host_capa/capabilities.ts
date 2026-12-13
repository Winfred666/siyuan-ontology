import type { IRegisteredCapability, ISiyuan } from "siyuan/kernel";
import { z } from "zod/v4";
import { AgentUri as uri, TargetId as id, WriteBatch } from "../../../contracts/pending-batch";
import { openUISources } from "../../../backend_core/host_capa/links";
import { validateOpenUI } from "../../../backend_core/host_capa/openui";
import { prefabSlot } from "../prefabs";
import { pendingBatches } from "../pending-batches";
import { createKernelRequest } from "../api";
import { createAgentNotes, agentURI } from "./notes";
import { createAgentCanvas, validatePath } from "./canvas";

const proseRule = "Prose: agent_lint.maxTextChars (default 200 visible characters per block including inline code; excludes fenced code and OpenUI).";
const rectangle = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }).strict();
const canvas = z.object({ action: z.enum(["read", "update", "pack", "stack", "align", "distribute", "move_group"]),
    node_ids: z.array(id).min(1), rect: rectangle.optional(), near: id.optional(), agent_uri: uri.optional(),
    gap: z.number().nonnegative().optional(), axis: z.string().optional(), edge: z.string().optional(), dx: z.number().optional(), dy: z.number().optional() }).strict();

export const requiredNativeDeny = ["asset", "attr", "bazaar", "block", "bookmark", "dailynote", "database", "document", "file", "history",
    "http_request", "image", "import", "inbox", "mcp", "memory", "notebook", "pdf", "ref", "repo", "skill", "snippet", "sync", "tag", "template", "unzip", "web_fetch"]
    .map(name => `native/backend/${name}`);
const safeNativeReads = ["sql", "search", "outline", "export", "system", "workspace", "log", "question"].map(name => `native/backend/${name}`);

export function createAgentCapabilities(api: ISiyuan) {
    const notes = createAgentNotes(createKernelRequest(api), api.storage);
    const geometry = createAgentCanvas(createKernelRequest(api), notes);
    const registered = new Map<string, IRegisteredCapability>();
    let stopped = true, pending = Promise.resolve();
    function serialize<T>(action: () => Promise<T>) {
        const operation = pending.then(() => { if (stopped) throw new Error("Plugin capabilities are unloading."); return action(); });
        pending = operation.then(() => {}, () => {});
        return operation;
    }
    function contract() {
        const overrides: Record<string, string> = {};
        for (const id of safeNativeReads) overrides[id] = "allow";
        for (const id of requiredNativeDeny) overrides[id] = "deny";
        for (const tool of registered.values()) overrides[tool.id] = "allow";
        return { endpoint: "/mcp", authentication: "Native SiYuan API token (Authorization: Token <token>); enable native access authentication for unauthenticated 401.",
            capabilities: [...registered.values()].map(({ id, name }) => ({ id, name })), requiredNativeDeny,
            policy: { default: "deny", overrides }, policyTargets: ["ai.agent.capabilityPolicy", "ai.mcp.exposurePolicy"],
            nativeRequirements: ["Initialize the native data repo key before sidechat write tools; SiYuan snapshots localWrite capabilities before dispatch.", "Enable native access authentication for unauthenticated HTTP 401."],
            readGuidance: "Use native sql, search, outline and export reads. SiYuan policies operate per capability, not per action; raw block/document/attr read actions are disabled with their writes.",
            review: "Use write_batch even for one edit. Pending keeps original Markdown and provenance on each block. Review decisions are not exposed to external agents." };
    }
    async function bind<T extends z.ZodRawShape>(name: string, schema: z.ZodObject<T>, description: string,
        handler: (input: z.infer<z.ZodObject<T>>) => unknown | Promise<unknown>, writes = true, actionEffects?: Record<string, { localRead?: boolean; localWrite?: boolean }>) {
        if (stopped) throw new Error("Plugin capabilities are unloading.");
        const inputSchema = z.toJSONSchema(schema, { io: "input", override({ jsonSchema }) {
            if (jsonSchema.pattern) jsonSchema.pattern = jsonSchema.pattern.replace(/\\u([\da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
        } });
        const tool = await api.agent.registerCapability(name, { description, inputSchema: { ...inputSchema, type: "object" },
            effects: { localRead: true, localWrite: writes }, actionEffects }, input => serialize(async () => handler(schema.parse(input))));
        registered.set(name, tool);
        if (stopped) await api.agent.unregisterCapability(name);
    }
    async function stop() {
        stopped = true;
        await pending;
        const names = [...registered.keys()];
        await Promise.all(names.map(async name => { await api.agent.unregisterCapability(name); registered.delete(name); }));
    }
    async function start() {
        stopped = false;
        try {
            await bind("write_batch", WriteBatch, "Batch Markdown leaf edits, canvas creations and document changes. Document moves and deletions execute immediately. Confirm acknowledges them; Reject cannot undo them. Reuse batch_id only with the same agent_uri and reason. Fence OpenUI with ;;;ontology/openui and ;;; on separate lines, not backticks. Written blocks: id, type, content. SiYuan blocks.type: d/p/h/c/custom (document/paragraph/heading/code/custom). " + proseRule, async input => {
                const warnings: Record<number, unknown> = {};
                for (const op of input.operations) if (op.action === "create_node") validatePath(op.path);
                const sources = input.operations.flatMap(op => "markdown" in op ? openUISources(op.markdown) : []);
                if (sources.length) await validateOpenUI(sources, prefabSlot(api).library());
                const result = await pendingBatches(api).writeBatch(input, (index, items) => { if (items.length) warnings[index] = items; });
                const batch = Object.keys(warnings).length ? { ...result, warnings } : result;
                const ids = result.results.flatMap(op => op.status === "applied" ? op.block_ids : []);
                if (!ids.length) return batch;
                try {
                    return { ...batch, blocks: await notes.readBlocks(ids) };
                } catch (error) {
                    return { ...batch, error: "Write applied; block readback failed: " + String(error) };
                }
            });
            await bind("canvas", canvas, "Read or update parent-relative geometry. Layout pack/stack/align/distribute/move_group on same-parent documents only. Geometry-only changes preserve content baselines and provenance. No hierarchy moves.", async input => {
                if (input.action === "read") return Object.fromEntries(await Promise.all(input.node_ids.map(async id => [id, await geometry.geometry(id)])));
                const agent_uri = agentURI(input.agent_uri ?? "");
                if (input.action === "update") {
                    if (input.node_ids.length !== 1 || !input.rect) throw new Error("update requires one node and rect.");
                    await geometry.document(input.node_ids[0]);
                    return geometry.apply({ [input.node_ids[0]]: input.rect });
                }
                return geometry.layout({ ...input, action: input.action, agent_uri });
            }, false, Object.fromEntries(["update", "pack", "stack", "align", "distribute", "move_group"].map(action => [action, { localRead: true, localWrite: true }])));
            await bind("agent_contract", z.object({}).strict(), "Read registered capability IDs and the required native Agent/MCP policy. Setup must apply it to both Agent and MCP scopes; the plugin never changes user policy automatically.", contract, false);
        } catch (error) { await stop(); throw error; }
    }
    return { start, stop, contract };
}
