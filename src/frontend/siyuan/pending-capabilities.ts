import type { Plugin } from "siyuan";
import { collectEditableText } from "./agent-native-diff";
import { acceptAgentBlock, BEFORE_AGENT, isDeletedBlock, NEW_BLOCK, readAgentBlock, type AgentBlock } from "./agent-snapshot";
import { diffText } from "./agent-text-diff";
import { collectPending } from "./pending";

async function fingerprint(id: string, { attrs, block }: AgentBlock) {
    if (block) {
        for (const node of [block, ...block.querySelectorAll("[data-node-id]")]) {
            const names = node.getAttributeNames().sort();
            for (const name of names) {
                const attr = node.removeAttributeNode(node.getAttributeNode(name)!);
                node.setAttributeNode(attr);
            }
        }
    }
    const content = JSON.stringify([id, attrs.updated, attrs[BEFORE_AGENT], attrs["custom-agent-uri"], block?.outerHTML ?? attrs.title]);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
    return Array.from(new Uint8Array(digest, 0, 16), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function review(id: string) {
    const current = await readAgentBlock(id);
    const { attrs, block } = current;
    const baseline = attrs[BEFORE_AGENT];
    const before = baseline === NEW_BLOCK ? "" : baseline;
    const after = !block ? attrs.title
        : block.dataset.type === "NodeCustomBlock" ? block.dataset.content ?? ""
        : collectEditableText(block).text;
    const kind = baseline === NEW_BLOCK ? "new" : block && isDeletedBlock(block, baseline) ? "delete" : "edit";
    return {
        id, kind, agent_uri: attrs["custom-agent-uri"] ?? "", before, after,
        diff: diffText(before, after), fingerprint: await fingerprint(id, current),
    };
}

export function registerPendingCapabilities(plugin: Plugin) {
    plugin.addAgentCapability({
        name: "review_pending",
        description: "Review pending diffs. Pass next unchanged to review_pending until null, before accepting any changes. For oversized changes concatenate jsonPart strings for the same fingerprint to read one change. Removed ranges index before; added ranges index after.",
        inputSchema: {
            type: "object", additionalProperties: false,
            properties: {
                offset: { type: "integer", minimum: 0 },
                part: { type: "integer", minimum: 0 },
                fingerprint: { type: "string" },
            },
        },
        effects: { localRead: true },
        async handler({ offset = 0, part = 0, fingerprint: expected }) {
            if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0
                || typeof part !== "number" || !Number.isSafeInteger(part) || part < 0) {
                return { error: "Use the next arguments returned by review_pending." };
            }
            const items = await collectPending();
            const total = items.length;
            const changes: Awaited<ReturnType<typeof review>>[] = [];
            let remaining = 30000;
            for (let index = offset; index < total; index++) {
                const change = await review(items[index].uri.slice("siyuan://blocks/".length));
                const json = JSON.stringify(change);
                if (part || json.length > remaining) {
                    if (changes.length) break;
                    if (part && (expected !== change.fingerprint || part >= json.length)) {
                        return { error: "Pending change moved or changed. Restart review_pending." };
                    }
                    const jsonPart = json.slice(part, part + 14000);
                    const end = part + jsonPart.length;
                    const next = end < json.length ? { offset, part: end, fingerprint: change.fingerprint }
                        : offset + 1 < total ? { offset: offset + 1 } : null;
                    const page = { total, changes, id: change.id, fingerprint: change.fingerprint, jsonPart, next };
                    return { result: JSON.stringify(page), structuredContent: page };
                }
                changes.push(change);
                remaining -= json.length + 1;
            }
            const end = offset + changes.length;
            const page = { total, changes, next: end < total ? { offset: end } : null };
            return { result: JSON.stringify(page), structuredContent: page };
        },
    });
    plugin.addAgentCapability({
        name: "accept_pending",
        description: "Accept one explicitly selected pending change using its id and fingerprint from review_pending.",
        inputSchema: {
            type: "object", additionalProperties: false, required: ["id", "fingerprint"],
            properties: { id: { type: "string" }, fingerprint: { type: "string" } },
        },
        effects: { localRead: true, localWrite: true },
        async handler({ id, fingerprint: expected }) {
            if (typeof id !== "string" || !id || typeof expected !== "string" || !expected) {
                return { error: "Select one id and fingerprint from review_pending." };
            }
            await acceptAgentBlock(id, [], async current => {
                if (await fingerprint(id, current) !== expected) throw new Error("Stale change. Run review_pending again.");
            });
            return { result: `Accepted ${id}.`, structuredContent: { accepted: id } };
        },
    });
}
