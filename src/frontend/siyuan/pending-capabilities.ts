import type { Plugin } from "siyuan";
import { activeItems, decide, listActive, reviewChanges } from "./pending-review";

const batch_id = { type: "string", minLength: 1 };

function response(data: object) {
    return { result: JSON.stringify(data), structuredContent: data };
}

export function registerPendingCapabilities(plugin: Plugin, refresh: () => void) {
    plugin.addAgentCapability({
        name: "review_pending",
        description: "List active Pending batches. Supply batch_id to review its individual changes and item IDs.",
        inputSchema: { type: "object", additionalProperties: false, properties: { batch_id } },
        effects: { localRead: true },
        async handler(args) {
            const id = args.batch_id;
            if (id !== undefined && typeof id !== "string") return { error: "Expected a batch ID." };
            const batches = await listActive(plugin, id);
            if (!id || !batches.length) return response({ batches });
            return response({ ...batches[0], items: await reviewChanges(plugin, batches[0]) });
        },
    });
    for (const decision of ["accept", "reject"] as const) {
        plugin.addAgentCapability({
            name: `${decision}_pending`,
            description: decision === "accept" ? "Accept reviewed item IDs in one Pending batch, including applied notifications."
                : "Reject reviewed item IDs in one Pending batch, leaving applied notifications pending.",
            inputSchema: {
                type: "object", additionalProperties: false, required: ["batch_id", "item_ids"],
                properties: { batch_id, item_ids: { type: "array", items: { type: "string" }, minItems: 1, uniqueItems: true } },
            },
            effects: { localRead: true, localWrite: true },
            async handler({ batch_id, item_ids }) {
                if (typeof batch_id !== "string" || !Array.isArray(item_ids) || !item_ids.every((id): id is string => typeof id === "string")) {
                    return { error: "Select a batch and item IDs from review_pending." };
                }
                try {
                    const batch = await decide(plugin, { batch_id, item_ids, decision });
                    return response({ batch_id, remaining: activeItems(batch) });
                } catch (error) {
                    return { error: String(error) };
                } finally { refresh(); }
            },
        });
    }
}
