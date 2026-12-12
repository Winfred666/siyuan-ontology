import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";
import { checkMarkdownLinks, isAgentURI } from "../../../backend_core/host_capa/links";
import { inspectAgentDOM, softLint } from "../../../backend_core/host_capa/text";
import type { createKernelRequest } from "../api";

export const BEFORE_AGENT = "custom-ontology-before-agent";
export const AGENT_URI = "custom-agent-uri";
export const NEW_BLOCK = "__NEW__";
export const DELETE_BLOCK = "__DELETE__";
const DISPLAY_LIMIT = 40;
const LABEL_LIMIT = 24;
const EMPTY = "\u200b";
type Request = ReturnType<typeof createKernelRequest>;
export interface NoteWrite { action: "append" | "prepend" | "insert" | "update" | "delete"; id: string; markdown?: string; agent_uri: string; block_limit?: number }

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
    function label(arg: ASTNode | undefined, field: string, limit = LABEL_LIMIT) {
        if (arg?.k !== "Str") return;
        const text = arg.v;
        const multiline = /[\r\n]/.test(text);
        if (!multiline && /^(?:[a-z][\w+.-]*:\S+|[~.]*[/\\].+|\S+[/\\]\S+|_\w+|[a-z0-9]+(?:[-_.][a-z0-9]+)+)$/i.test(text)) return;
        if (multiline || [...text].length > limit) throw new Error(`OpenUI ${field}: use one line of at most ${limit} characters.`);
    }
    function inspect(node: ASTNode) {
        if (node.k === "Arr") return node.els.forEach(inspect);
        if (node.k !== "Comp" || node.name === "Query" || node.name === "Mutation") return;
        const [first, second, third] = node.args;
        switch (node.name) {
            case "Text": label(first, "Text.text", DISPLAY_LIMIT); break;
            case "Button": label(first, "Button.label"); break;
            case "Input": label(second, "Input.label"); break;
            case "Chart":
                label(second, "Chart.title", DISPLAY_LIMIT);
                if (third?.k === "Arr") third.els.forEach(item => label(item, "Chart.labels"));
                break;
            default: node.args.forEach(inspect);
        }
    }
    const lines = value.split(/\r\n?|\n/);
    for (let i = 0; i < lines.length; i++) {
        const opening = /^ {0,3}(`{3,}|~{3,}|;;;)(.*)$/.exec(lines[i]);
        if (!opening) continue;
        const [, fence, info] = opening;
        if (fence[0] === "`" && info.includes("`")) continue;
        const start = i + 1;
        while (++i < lines.length) {
            const closing = /^ {0,3}(`{3,}|~{3,}|;;;)[ \t]*$/.exec(lines[i]);
            if (closing?.[1].startsWith(fence)) break;
        }
        if (!["openui", "ontology/openui"].includes(info.trim())) continue;
        const tokens = tokenize(lines.slice(start, i).join("\n"));
        const statements = split(tokens);
        if (!statements.length) inspect(parseExpression(tokens));
        for (const statement of statements) inspect(parseExpression(statement.tokens));
    }
    checkMarkdownLinks(lines.join("\n"));
    return value;
}

function writableAttrs(attrs: Record<string, string>) {
    return Object.fromEntries(Object.entries(attrs).filter(([key]) => !["id", "updated", "tabs-active-id"].includes(key))
        .map(([key, value]) => [key, value.replace(/\n/g, "_esc_newline_")]));
}

export function createAgentNotes(request: Request) {
    const flush = () => request("/api/sqlite/flushTransaction", {});
    const attrs = (id: string) => request<Record<string, string>>("/api/attr/getBlockAttrs", { id: nativeID(id) });
    async function snapshot(id: string) {
        const result = await request<{ dom: string }>("/api/block/getBlockDOM", { id: nativeID(id) });
        if (typeof result?.dom !== "string") throw new Error("Native DOM inspection failed; no write performed.");
        return inspectAgentDOM(result.dom);
    }
    async function stamp(id: string, previous: Record<string, string>, before: string, uri: string) {
        const live = await attrs(id);
        await request("/api/attr/setBlockAttrs", { id, attrs: { ...writableAttrs(previous), ...writableAttrs(live),
            [BEFORE_AGENT]: before.replace(/\n/g, "_esc_newline_"), [AGENT_URI]: uri } });
    }
    async function tagNew(root: string, uri: string, blockLimit = 20) {
        await flush();
        const blocks = await snapshot(root);
        const tagged = [...new Set([root, ...blocks.keys()])];
        for (const id of tagged) await stamp(id, {}, NEW_BLOCK, uri);
        await flush();
        return { tagged, warnings: softLint([...blocks.values()], blockLimit) };
    }
    async function metadata(id: string, patch: Record<string, string>, uri: string) {
        agentURI(uri); nativeID(id); await flush();
        const live = await attrs(id);
        await request("/api/attr/setBlockAttrs", { id, attrs: { ...writableAttrs(live), ...patch, [AGENT_URI]: uri } });
    }
    async function write(input: NoteWrite) {
        const { action, id, agent_uri: uri, block_limit: blockLimit = 20 } = input;
        agentURI(uri); nativeID(id);
        if (action !== "delete" && input.markdown === undefined) throw new Error("markdown is required.");
        const markdown = action === "delete" ? "" : agentMarkdown(input.markdown!);
        await flush();
        const info = await request<{ rootID: string }>("/api/block/getBlockInfo", { id });
        const root = nativeID(info.rootID);
        const before = await snapshot(root);
        const target = before.get(id);
        const replacing = action === "update" || action === "delete";
        if (replacing && (!target || [...before.values()].some(block => block.parent === id))) throw new Error("Edit individual leaf blocks; document/container replacement would lose review baselines.");
        const saved = replacing ? await attrs(id) : {};
        const baseline = saved[BEFORE_AGENT] || target?.visible || EMPTY;
        if (replacing && !saved[BEFORE_AGENT] && [NEW_BLOCK, DELETE_BLOCK].includes(target!.visible)) throw new Error("Original text collides with a reserved review sentinel.");
        if (replacing && saved[BEFORE_AGENT] === NEW_BLOCK && !markdown.trim()) {
            await request("/api/block/deleteBlock", { id });
            await flush();
            return { write_applied: true, deleted: [id], tagged: [], warnings: [], staging: {} };
        }
        if (replacing) await stamp(id, saved, baseline, uri);
        const route = action === "delete" ? "update" : action;
        const placement = action === "append" || action === "prepend" ? { parentID: id } : action === "insert" ? { previousID: id } : { id };
        try {
            await request(`/api/block/${route}Block`, { ...placement, dataType: "markdown", data: markdown });
        } catch (error) {
            if (replacing) {
                await flush();
                if ((await snapshot(root)).get(id)?.visible === target!.visible) await stamp(id, saved, saved[BEFORE_AGENT] || "", saved[AGENT_URI] || uri);
            }
            throw error;
        }
        const tagged: string[] = [], staging: Record<string, string> = {};
        try {
            await flush();
            const after = await snapshot(root);
            const touched = [...after.values()].filter(block => !before.has(block.id) || replacing && block.id === id);
            if (!touched.length) throw new Error("Native DOM inspection did not find the written blocks.");
            for (const block of touched) {
                const old = block.id === id && replacing;
                const original = baseline === EMPTY ? "" : baseline;
                const next = old ? baseline !== NEW_BLOCK && block.visible === original ? "" : baseline : NEW_BLOCK;
                await stamp(block.id, old ? saved : {}, next, uri);
                tagged.push(block.id);
                staging[block.id] = next === NEW_BLOCK ? NEW_BLOCK : next && !block.visible && !block.media ? DELETE_BLOCK : next ? "modified" : "";
            }
            await flush();
            if (replacing && !after.has(id)) throw new Error("Native update removed the target ID; inspect the document before retrying.");
            return { write_applied: true, tagged, staging, warnings: softLint(touched, blockLimit) };
        } catch (error) {
            return { write_applied: true, tagged, staging, error: String(error), guidance: "Write committed; inspect live blocks and audit attributes before retrying." };
        }
    }
    return { write, tagNew, metadata, snapshot, flush, attrs };
}
