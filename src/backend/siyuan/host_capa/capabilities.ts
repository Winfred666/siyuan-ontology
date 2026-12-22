import type { IRegisteredCapability, ISiyuan } from "siyuan/kernel";
import { z } from "zod/v4";
import { AgentUri as uri, TargetId as id, WriteBatch, type WriteBatchResult } from "../../../contracts/pending-batch";
import { inspectMarkdown } from "../../../backend_core/host_capa/links";
import { validateOpenUI } from "../../../backend_core/host_capa/openui";
import type { softLint } from "../../../backend_core/host_capa/text";
import { prefabSlot } from "../prefabs";
import { pendingBatches } from "../pending-batches";
import { createKernelRequest } from "../api";
import { AGENT_URI, createAgentNotes, agentURI } from "./notes";
import { createAgentCanvas, validatePath } from "./canvas";

const proseRule = "Prose: agent_lint.maxTextChars (default 200 visible characters per block including inline code; excludes fenced code and OpenUI).";
const rectangle = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }).strict();
const canvas = z.object({ action: z.enum(["read", "update", "pack", "stack", "align", "distribute", "move_group"]),
    node_ids: z.array(id).min(1), rect: rectangle.optional(), near: id.optional(), agent_uri: uri.optional(),
    gap: z.number().nonnegative().optional(), axis: z.string().optional(), edge: z.string().optional(), dx: z.number().optional(), dy: z.number().optional() }).strict();
const userAttribute = z.string().regex(/^(name|alias|memo|bookmark|tags|icon|title-img|custom-[a-z0-9_-]+)$/)
    .refine(key => key !== AGENT_URI && key !== "custom-canvas" && !key.startsWith("custom-ontology-"), "Plugin-owned attribute.");
const attr = z.strictObject({ action: z.enum(["get", "set"]), id,
    attrs: z.record(userAttribute, z.string().nullable()).optional().describe("For set: name, alias, memo, bookmark, tags, icon, title-img or user custom-* keys. Null or empty string clears a key."),
});

const nativeWritePaths = {
    block: "insert, append, prepend, update, move, delete",
    document: "create, duplicate, rename, move, delete",
    dailynote: "create, append, prepend",
    database: "create inserts a database block",
    inbox: "convert creates documents",
    attr: "set can overwrite Pending baselines, batch ownership and provenance",
    notebook: "remove deletes contained documents",
    repo: "checkout/file_rollback restore workspace data",
    sync: "perform/download replace local data",
    import: "md/sy/data write documents or restore data",
    file: "write/edit/delete/copy/rename reach workspace data",
    unzip: "extracts into workspace data",
};
export const requiredNativeDeny = Object.keys(nativeWritePaths).map(name => `native/backend/${name}`);
const manualReview = ["plugin/frontend/ontology/accept_pending", "plugin/frontend/ontology/reject_pending"];
const review = "Use write_batch for one or many edits. Put all operations for one logical change in one batch with a short reason. Continue with its batch_id, the same source and reason. Check each result; retry only failed operations. Leave decisions to the user in Pending.";

const runtimeLimit = "Runtime: deployed bundles and manifest only, no source.";
const bundleWarning = "NEVER read or grep compiled .js/.cjs bundles (index.js, kernel.js, deployed prefabs).";
const prefabFirst = "Call agent_contract first for prefab usage, OpenUI blocks/URIs and troubleshooting. " + bundleWarning + "\n";
const authoring = "For OpenUI URI and block syntax, call agent_contract with {} (omit prefab) before looking up names.";
const prefabHelp = authoring + ' Query the live manifest via agent_contract: {"prefab":"list"} for names, {"prefab":"Name"} for exact-name usage. '
    + 'For source, debugging, redevelopment or redeploy, return the top-level repo JSON including sourceUri directly. Get just that JSON with {"prefab":"source"}.';
const contractInput = z.strictObject({
    prefab: z.string().min(1).optional().describe(prefabHelp),
});
const prefabManifest = z.object({
    catalog: z.record(z.string(), z.unknown()),
    openuiUsageGuidance: z.string(),
    editGuidance: z.string(),
});
const prefabProps = z.object({ params: z.object({ properties: z.record(z.string(), z.unknown()) }) });

function liveManifest(schemasCjs?: string) {
    const banner = schemasCjs?.match(/^\/\/ Prefab manifest: (.+)/);
    if (!banner) return;
    try {
        return prefabManifest.parse(JSON.parse(banner[1]));
    } catch {
        return;
    }
}

// TODO: Make these warnings configurable so they can point to each vault’s meta/ schema as links change.
const warningMessages: Record<string, string> = {
    "missing-predicate": "See meta/ to choose a predicate for this relationship.",
    "multiline-paragraph": "Split multiline paragraphs into separate blocks.",
    "document-block-count": "Block count exceeds the advisory limit.",
};

function batchWarnings(results: WriteBatchResult["results"], checks: ReturnType<typeof inspectMarkdown>[], lint: ReturnType<typeof softLint>[]) {
    const groups: Record<string, { message: string; operations: Set<number> }> = {};
    function add(kind: string, index: number, detail?: string) {
        const group = groups[kind] ??= { message: warningMessages[kind], operations: new Set<number>() };
        if (detail) group.message += group.operations.has(index) ? `, ${detail}` : ` [${index}]: ${detail}`;
        group.operations.add(index);
    }
    for (const [index, result] of results.entries()) {
        if (result.status === "failed") continue;
        if (checks[index].linksWithoutPredicate.some(url => /^siyuan:\/\//i.test(url))) add("missing-predicate", index);
        for (const item of lint[index] ?? []) add(item.kind, index, item.block ?? `${item.count} > ${item.limit}`);
    }
    return Object.entries(groups).map(([kind, { message, operations }]) => ({ kind, message, operations: [...operations] }));
}

export function createAgentCapabilities(api: ISiyuan) {
    const request = createKernelRequest(api);
    const notes = createAgentNotes(request, api.storage);
    const geometry = createAgentCanvas(request, notes);
    const registered = new Map<string, IRegisteredCapability>();
    let stopped = true, pending = Promise.resolve();
    function serialize<T>(action: () => Promise<T>) {
        const operation = pending.then(() => { if (stopped) throw new Error("Plugin capabilities are unloading."); return action(); });
        pending = operation.then(() => {}, () => {});
        return operation;
    }
    function contract({ prefab }: z.infer<typeof contractInput> = {}) {
        const { sourceUri, schemasCjs } = prefabSlot(api).snapshot() ?? {};
        const manifest = liveManifest(schemasCjs);
        const repo = { sourceUri: sourceUri || null, ...(manifest && { editGuidance: manifest.editGuidance }) };
        if (prefab === "source") return repo;
        if (prefab) {
            if (!manifest) return { error: "No live prefab manifest available. " + authoring };
            const { catalog, openuiUsageGuidance } = manifest;
            if (prefab === "list") return { names: Object.keys(catalog) };
            if (!Object.hasOwn(catalog, prefab)) return { error: "Unknown prefab. " + authoring + ' Use {"prefab":"list"} for deployed names.' };
            const usage = catalog[prefab];
            const props = prefabProps.safeParse(usage).data?.params.properties;
            return { name: prefab, usage, argumentOrder: Object.keys(props ?? {}), openuiUsageGuidance };
        }
        const overrides: Record<string, string> = { "native/backend/bookmark": "allow" };
        for (const id of requiredNativeDeny) overrides[id] = "deny";
        for (const tool of registered.values()) overrides[tool.id] = "allow";
        const sidechatOverrides = { ...overrides };
        for (const id of requiredNativeDeny) sidechatOverrides[id] = "allow";
        for (const id of manualReview) sidechatOverrides[id] = "deny";
        return { about: runtimeLimit + " " + bundleWarning, repo,
            openui: {
                uri: "openui://Name?prop=value uses exact prop keys. Encode values with URLSearchParams, using JSON for non-strings.",
                block: 'For OpenUI widgets in write_batch, pass positional arguments in argumentOrder, not sorted params.properties order. Fence on separate lines, not backticks:\n;;;ontology/openui\nroot = Name("value")\n;;;'
                    + "\n\nFor diagrams, use a raw D2 code block, not an OpenUI widget. Set link: on a nested container (Backend) and a shape (API):"
                    + "\n```d2\nSystem: {\n  Backend: {\n    link: https://example.org/backend\n    API: {link: https://example.org/api}\n  }\n}\n```",
            },
            prefabHelp,
            endpoint: "/mcp", authentication: "Native SiYuan API token (Authorization: Token <token>); enable native access authentication for unauthenticated 401.",
            capabilities: [...registered.values()].map(({ id, name }) => ({ id, name })), requiredNativeDeny, nativeWritePaths,
            policy: { overrides }, sidechat: { overrides: sidechatOverrides }, manualReview, policyTargets: ["ai.agent.capabilityPolicy", "ai.mcp.exposurePolicy"],
            nativeRequirements: ["Initialize the native data repo key before sidechat write tools; SiYuan snapshots localWrite capabilities before dispatch.", "Enable native access authentication for unauthenticated HTTP 401.",
                "Native http_request blocks private IPs. If your SiYuan API is publicly reachable, restrict HTTP access separately. Never forward the API token."],
            readGuidance: "Sidechat can enumerate notebooks, documents and blocks with native tools. On MCP, use sql.query on blocks for Markdown by id and document listings (type='d'), search.fulltext for discovery, outline.get for headings and export.md for the document body. Both scopes support bookmark and Ontology attr.",
            nativeActions: "requiredNativeDeny applies only to MCP. Sidechat uses SiYuan's native approval settings, including for setup and imports. Native writes bypass Pending. Use write_batch for note edits and never change review or provenance fields. Use history.rollback only for an explicitly requested restore, asset.create_html for ordinary HTML attachments (not Ontology OpenUI) and tag for workspace tag management.",
            review };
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
            await bind("write_batch", WriteBatch, prefabFirst + review + "\ncreate_node requires type (e.g. project for type/project); see meta/ for vault types.\n"
                + "Document moves and deletions take effect immediately. Confirm acknowledges them; Reject cannot undo them. Written blocks: id, type, content. SiYuan blocks.type: d/p/h/c/custom (document/paragraph/heading/code/custom). " + proseRule, async input => {
                for (const op of input.operations) if (op.action === "create_node") validatePath(op.path);
                const checks = input.operations.map(op => inspectMarkdown("markdown" in op ? op.markdown : ""));
                const sources = checks.flatMap(check => check.sources);
                if (sources.length) await validateOpenUI(sources, prefabSlot(api).library());
                const lint: ReturnType<typeof softLint>[] = [];
                const result = await pendingBatches(api).writeBatch(input, (index, items) => { lint[index] = items; });
                const warnings = batchWarnings(result.results, checks, lint);
                const batch = warnings.length ? { ...result, warnings } : result;
                const ids = result.results.flatMap(op => op.status === "applied" ? op.block_ids : []);
                if (!ids.length) return batch;
                try {
                    return { ...batch, blocks: await notes.readBlocks(ids) };
                } catch (error) {
                    return { ...batch, error: "Write applied; block readback failed: " + String(error) };
                }
            });
            await bind("canvas", canvas, prefabFirst + "Read or update parent-relative geometry. Layout pack/stack/align/distribute/move_group on same-parent documents only. Geometry-only changes preserve content baselines and provenance. No hierarchy moves.", async input => {
                if (input.action === "read") return Object.fromEntries(await Promise.all(input.node_ids.map(async id => [id, await geometry.geometry(id)])));
                const agent_uri = agentURI(input.agent_uri ?? "");
                if (input.action === "update") {
                    if (input.node_ids.length !== 1 || !input.rect) throw new Error("update requires one node and rect.");
                    await geometry.document(input.node_ids[0]);
                    return geometry.apply({ [input.node_ids[0]]: input.rect });
                }
                return geometry.layout({ ...input, action: input.action, agent_uri });
            }, false, Object.fromEntries(["update", "pack", "stack", "align", "distribute", "move_group"].map(action => [action, { localRead: true, localWrite: true }])));
            await bind("attr", attr, prefabFirst + "Get block or document attributes by id, or set user attributes immediately without touching Pending or provenance. Read first before replacing comma-separated tags. Use write_batch for note content.", async ({ action, id, attrs }) => {
                if (action === "set") {
                    if (!attrs || !Object.keys(attrs).length) throw new Error("set requires user attributes.");
                    const patch = Object.fromEntries(Object.entries(attrs).map(([key, value]) => [key, value ?? ""]));
                    await request("/api/attr/setBlockAttrs", { id, attrs: patch });
                    await notes.flush();
                } else if (attrs) throw new Error("get takes only an id.");
                return notes.attrs(id);
            }, false, { set: { localRead: true, localWrite: true } });
            await bind("agent_contract", contractInput, runtimeLimit + " " + prefabFirst + authoring + "\n"
                + "Merge sidechat.overrides into ai.agent.capabilityPolicy and policy.overrides into ai.mcp.exposurePolicy. Preserve defaults and unrelated overrides. Leave Pending decisions to the user.", contract, false);
        } catch (error) { await stop(); throw error; }
    }
    return { start, stop, contract };
}
