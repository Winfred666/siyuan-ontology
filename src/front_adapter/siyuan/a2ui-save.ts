import type { A2UIAuthoring, SavedA2UI } from "../../front/fcomponent/a2ui-draft";
import { readA2UISurfaces } from "../../front/fcomponent/a2ui-model";
import { chooseA2UINotebook } from "./a2ui-destination";

const BLOCK_ID = /^\d{14}-[a-z0-9]{7}$/;
interface CodeBlock { id: string; content: string; markdown: string }

async function request<T>(route: string, body: object = {}): Promise<T> {
    const response = await fetch(`/api/${route}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Save API failed (HTTP ${response.status}). Draft retained.`);
    const result = await response.json() as { code: number; msg?: string; data: T };
    if (result.code !== 0) throw new Error(result.msg || "Native API failed. Draft retained.");
    return result.data;
}

function nativeId(id: string): string {
    if (!BLOCK_ID.test(id)) throw new Error("A native block ID is required.");
    return id;
}

async function firstCode(id: string): Promise<CodeBlock> {
    const blocks = await request<CodeBlock[]>("query/sql", {
        stmt: `SELECT id, content, markdown FROM blocks WHERE root_id = '${nativeId(id)}' AND type = 'c' LIMIT -1`,
    });
    const candidates = (blocks ?? []).filter(block => /^(`{3,}|~{3,})jsonl?\s*\r?\n/i.test(block.markdown));
    const ordered = await Promise.all(candidates.map(async block => ({ block,
        index: await request<number>("block/getBlockIndex", { id: block.id }) })));
    ordered.sort((a, b) => a.index - b.index);
    if (!ordered.length) throw new Error("No JSON/JSONL payload block. Draft retained.");
    return ordered[0].block;
}

async function markdown(id: string): Promise<string> {
    return (await request<{ kramdown: string }>("block/getBlockKramdown", { id })).kramdown;
}

export function payloadMarkdown(payload: string): string {
    const longest = Math.max(2, ...Array.from(payload.matchAll(/`+/g), match => match[0].length));
    const fence = "`".repeat(longest + 1);
    return `${fence}json\n${payload}\n${fence}`;
}

export function createA2UIAuthoring(): A2UIAuthoring {
    const load = async (id: string): Promise<SavedA2UI> => {
        const block = await firstCode(id);
        return { id, blockId: block.id, payload: block.content, markdown: await markdown(block.id) };
    };
    return {
        load,
        async save(payload, target, parentId, created) {
            readA2UISurfaces(payload);
            if (target) {
                const current = await firstCode(target.id);
                const before = await markdown(target.blockId);
                if (current.id !== target.blockId || before !== target.markdown) {
                    throw new Error("Payload changed in the native document. Draft retained; reopen the latest source before saving.");
                }
                const suffix = before.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1[^\n]*(?:\n|$)/, "");
                await request("block/updateBlock", { id: target.blockId, dataType: "markdown", data: payloadMarkdown(payload) + "\n" + suffix });
                return { ...target, payload, markdown: await markdown(target.blockId) };
            }
            let notebook: string;
            let path = "";
            if (parentId) {
                const rows = await request<{ box: string; hpath: string }[]>("query/sql", {
                    stmt: `SELECT box, hpath FROM blocks WHERE id = '${nativeId(parentId)}' AND type = 'd'`,
                });
                if (!rows?.length) throw new Error("The containing native document no longer exists. Draft retained.");
                notebook = rows[0].box;
                path = rows[0].hpath;
            } else {
                const { notebooks } = await request<{ notebooks: { id: string; name: string; closed: boolean }[] }>("notebook/lsNotebooks");
                notebook = await chooseA2UINotebook(notebooks.filter(item => !item.closed));
            }
            const id = await request<string>("filetree/createDocWithMd", {
                notebook, path: `${path}/Draft-${crypto.randomUUID().slice(0, 8)}.a2ui`, markdown: payloadMarkdown(payload),
            });
            created?.(id);
            const children = await request<{ id: string; type: string }[]>("block/getChildBlocks", { id });
            const code = children.find(block => block.type === "c");
            if (!code) throw new Error(`Created siyuan://blocks/${id}, but its payload could not be read. Draft retained.`);
            return { id, blockId: code.id, payload, markdown: await markdown(code.id) };
        },
    };
}
