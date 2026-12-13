import type { IRegisteredCapability, ISiyuan } from "siyuan/kernel";
import { z } from "zod/v4";
import { createKernelRequest } from "../api";
import { createAgentNotes, agentURI } from "./notes";
import { createAgentCanvas } from "./canvas";
import type { createPrefabService } from "../prefab-service";

const id = z.string().regex(/^\d{14}-[a-z0-9]{7}$/);
const uri = z.string().min(1).describe("Real source URI supplied by the outermost agent host; session, issue, thread, comment or run. Never invent one.");
const proseRule = "Rejects the entire write if any prose block exceeds agent_lint.maxTextChars (default 200 visible Unicode characters, including inline code, excluding Markdown syntax, fenced code and OpenUI). Multiline and block-count warnings are advisory.";
const note = z.object({ action: z.enum(["append", "prepend", "insert", "update", "delete"]), id,
    markdown: z.string().optional(), agent_uri: uri, block_limit: z.number().int().optional() }).strict();
const create = z.object({ notebook: id, path: z.string(), markdown: z.string(), near: id, agent_uri: uri,
    side: z.enum(["right", "below", "left", "above"]).optional(), gap: z.number().nonnegative().optional(), block_limit: z.number().int().optional() }).strict();
const rectangle = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }).strict();
const canvas = z.object({ action: z.enum(["read", "update", "pack", "stack", "align", "distribute", "move_group"]),
    node_ids: z.array(id).min(1), rect: rectangle.optional(), near: id.optional(), agent_uri: uri.optional(),
    gap: z.number().nonnegative().optional(), axis: z.string().optional(), edge: z.string().optional(), dx: z.number().optional(), dy: z.number().optional() }).strict();
const prefab = z.object({ action: z.enum(["list", "read", "search", "develop"]),
    name: z.string().regex(/^[\w-][\w.-]*\.(?:tsx?|css)$/).optional(), query: z.string().optional(), source: z.string().optional(), agent_uri: uri.optional() }).strict();

export const requiredNativeDeny = ["asset", "attr", "bazaar", "block", "bookmark", "dailynote", "database", "document", "file", "history",
    "http_request", "image", "import", "inbox", "mcp", "memory", "notebook", "pdf", "ref", "repo", "skill", "snippet", "sync", "tag", "template", "unzip", "web_fetch"]
    .map(name => `native/backend/${name}`);
const safeNativeReads = ["sql", "search", "outline", "export", "system", "workspace", "log", "question"].map(name => `native/backend/${name}`);

export function createAgentCapabilities(api: ISiyuan, prefabs: ReturnType<typeof createPrefabService>) {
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
            review: "Note __DELETE__ is an empty paragraph plus its original before-agent text, not a replacement baseline sentinel. Geometry preserves content baselines. Prefab development uses the existing validated source publication and a separate agent-prefabs audit record." };
    }
    async function bind<T extends z.ZodRawShape>(name: string, schema: z.ZodObject<T>, description: string,
        handler: (input: z.infer<z.ZodObject<T>>) => unknown | Promise<unknown>, writes = true, actionEffects?: Record<string, { localRead?: boolean; localWrite?: boolean }>) {
        if (stopped) throw new Error("Plugin capabilities are unloading.");
        const tool = await api.agent.registerCapability(name, { description, inputSchema: { ...z.toJSONSchema(schema), type: "object" },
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
            await bind("note_write", note, "Guarded Markdown leaf edits. id is target block, insert places after id, append/prepend use parent id. Read with native SQL/export first. Preserve first-edit visible text and live attrs; delete stages for native review, unaccepted NEW deletes immediately. No DOM, IAL, raw attrs or document/container replacement. " + proseRule, input => notes.write(input));
            await bind("create_node", create, "Create a native 60x60 canvas leaf beside a required same-parent near document; no overwrite. Requires saved sibling geometry. Stamp document and all child blocks as NEW with provenance. " + proseRule, input => geometry.create(input));
            await bind("canvas", canvas, "Read or update parent-relative geometry. Layout pack/stack/align/distribute/move_group on same-parent documents only. Geometry-only changes preserve content review baselines and stamp agent_uri. No hierarchy moves.", async input => {
                if (input.action === "read") return Object.fromEntries(await Promise.all(input.node_ids.map(async id => [id, await geometry.geometry(id)])));
                const agent_uri = agentURI(input.agent_uri ?? "");
                if (input.action === "update") {
                    if (input.node_ids.length !== 1 || !input.rect) throw new Error("update requires one node and rect.");
                    await geometry.document(input.node_ids[0]);
                    return geometry.apply({ [input.node_ids[0]]: input.rect }, agent_uri);
                }
                return geometry.layout({ ...input, action: input.action, agent_uri });
            }, false, Object.fromEntries(["update", "pack", "stack", "align", "distribute", "move_group"].map(action => [action, { localRead: true, localWrite: true }])));
            await bind("prefab", prefab, "Discover active OpenUI TS/TSX/CSS sources: list/read/search. develop reuses the native shared validator and compiler, publishes accepted CJS 1:1, and records provenance plus immutable original source in plugin storage. No arbitrary HTTP/run passthrough.", async input => {
                if (input.action === "list") return { files: prefabs.files() };
                if (input.action === "search") {
                    if (!input.query) throw new Error("query is required.");
                    return { files: prefabs.files().filter(file => prefabs.source(file.source)?.includes(input.query!)) };
                }
                if (!input.name) throw new Error("name is required.");
                if (input.action === "read") {
                    const source = prefabs.source(input.name);
                    if (source === undefined) throw new Error("Prefab source not found.");
                    return { name: input.name, source };
                }
                if (input.source === undefined) throw new Error("source is required.");
                return prefabs.develop(input.name, input.source, agentURI(input.agent_uri ?? ""));
            }, false, { develop: { localRead: true, localWrite: true } });
            await bind("agent_contract", z.object({}).strict(), "Read registered capability IDs and the required native Agent/MCP policy. Setup must apply it to both Agent and MCP scopes; the plugin never changes user policy automatically.", contract, false);
        } catch (error) { await stop(); throw error; }
    }
    return { start, stop, contract };
}
