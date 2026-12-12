import type { Plugin } from "siyuan";
import { collectEditableText } from "./agent-native-diff";
import { acceptAgentBlock, BEFORE_AGENT, flushAgentChanges, NEW_BLOCK, readAgentBlock, revertAgentBlock } from "./agent-snapshot";
import { diffText } from "./agent-text-diff";
import { queryPending } from "./pending";

const idsSchema = { type: "array", items: { type: "string", minLength: 1 }, minItems: 1 };

function response(data: object) {
    return { result: JSON.stringify(data), structuredContent: data };
}

async function reviewDiff(id: string) {
    const { attrs, block } = await readAgentBlock(id);
    const before = attrs[BEFORE_AGENT] === NEW_BLOCK ? "" : attrs[BEFORE_AGENT];
    const after = !block ? attrs.title
        : block.dataset.type === "NodeCustomBlock" ? block.dataset.content ?? ""
        : collectEditableText(block).text;
    return { agent_uri: attrs["custom-agent-uri"] ?? "", before, after, diff: diffText(before, after) };
}

export function registerPendingCapabilities(plugin: Plugin) {
    plugin.addAgentCapability({
        name: "review_pending",
        description: "Pending changes already exist in SiYuan blocks with root_id/hpath; filter here by hpath_prefix or root_id before accept/reject, never probe-write.",
        inputSchema: {
            type: "object", additionalProperties: false,
            properties: {
                hpath_prefix: { type: "string" }, root_id: { type: "string" },
                include_diff: { type: "boolean" }, ids: idsSchema,
            },
        },
        effects: { localRead: true },
        async handler({ hpath_prefix: prefix, root_id, include_diff, ids }) {
            const rows = await queryPending<{ id: string; kind: string; root_id: string; hpath: string }>(
                `b.id, b.root_id, b.hpath, CASE WHEN a.value = '${NEW_BLOCK}' THEN 'new'
                    WHEN b.type = 'p' AND trim(b.content) = '' AND trim(b.markdown) = '' THEN 'delete'
                    ELSE 'edit' END AS kind`,
            );
            const selected = Array.isArray(ids) ? new Set(ids) : undefined;
            const changes = [];
            for (const row of rows) {
                if (selected && !selected.has(row.id)) continue;
                if (root_id !== undefined && row.root_id !== root_id) continue;
                if (prefix !== undefined && row.hpath !== prefix && !row.hpath.startsWith(prefix + "/")) continue;
                changes.push(include_diff === true || selected ? { ...row, ...await reviewDiff(row.id) } : row);
            }
            return response({ total: changes.length, changes });
        },
    });
    for (const [action, key, apply] of [
        ["accept", "accepted", acceptAgentBlock],
        ["reject", "rejected", revertAgentBlock],
    ] as const) {
        plugin.addAgentCapability({
            name: `${action}_pending`,
            description: `${action === "accept" ? "Accept" : "Reject"} pending IDs selected from review_pending.`,
            inputSchema: {
                type: "object", additionalProperties: false, required: ["ids"], properties: { ids: idsSchema },
            },
            effects: { localRead: true, localWrite: true },
            async handler({ ids }) {
                if (!Array.isArray(ids) || !ids.length || !ids.every((id): id is string => typeof id === "string" && id.length > 0)) {
                    return { error: "Select pending IDs from review_pending." };
                }
                const applied = [], failed = [];
                for (const id of ids) {
                    try {
                        await apply(id);
                        applied.push(id);
                    } catch (error) {
                        failed.push({ id, reason: error instanceof Error ? error.message : String(error) });
                    }
                }
                await flushAgentChanges();
                const [{ remaining }] = await queryPending<{ remaining: number }>("count(*) AS remaining");
                return response({ [key]: applied, failed, remaining });
            },
        });
    }
}
