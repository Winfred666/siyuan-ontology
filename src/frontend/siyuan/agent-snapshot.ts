import { fetchSyncPost, type IProtyle } from "siyuan";

export const BATCH_ID = "custom-ontology-batch-id";
export const BEFORE_AGENT = "custom-ontology-before-agent";
export const NEW_BLOCK = "__NEW__";

export async function clearBeforeAttr(ids: string[]) {
    for (const id of ids) {
        const result = await fetchSyncPost("/api/attr/setBlockAttrs", { id, attrs: { [BEFORE_AGENT]: "" } });
        if (result.code !== 0) throw new Error(result.msg || "Could not clear pre-agent text.");
    }
}

export function deletedLabel(before: string) {
    const text = before.replace(/[\u200b\u2060]/g, "").replace(/\s+/g, " ").trim();
    if (!text) return "Empty block is deleted";
    const prefix = [...text.split(" ").slice(0, 3).join(" ")].slice(0, 16).join("").trimEnd();
    return `“${prefix}${prefix.length < text.length ? "…" : ""}” is deleted`;
}

export function deletedEditable(block: Element, before: string) {
    if (!before || before === NEW_BLOCK || block.getAttribute("data-type") !== "NodeParagraph") return null;
    const editable = block.querySelector(":scope > [contenteditable]");
    return editable && !(editable.textContent ?? "").replace(/[\u200b\u2060]/g, "")
        && !editable.querySelector("img,iframe,video,audio,input,svg,[data-type]") ? editable : null;
}

export async function flushAgentChanges() {
    const flushed = await fetchSyncPost("/api/sqlite/flushTransaction", {});
    if (flushed.code !== 0) throw new Error(flushed.msg || "Could not read current block state.");
}

async function freshAttrs(id: string) {
    await flushAgentChanges();
    const attrResp = await fetchSyncPost("/api/attr/getBlockAttrs", { id });
    if (attrResp.code !== 0 || !attrResp.data || typeof attrResp.data !== "object") {
        throw new Error(attrResp.msg || "Could not read block attributes.");
    }
    const attrs = attrResp.data as Record<string, string>;
    if (attrs[BATCH_ID]) throw new Error("Review this change in its Pending batch.");
    return attrs;
}

export async function readAgentBlock(id: string) {
    const attrs = await freshAttrs(id);
    if (!attrs[BEFORE_AGENT]) throw new Error("Block has no pre-agent text.");
    if (attrs.type === "doc") return { attrs, block: null };
    const response = await fetchSyncPost("/api/block/getBlockDOM", { id });
    if (response.code !== 0 || !response.data?.dom) throw new Error(response.msg || "Block no longer exists.");
    const native = document.createElement("div");
    native.innerHTML = response.data.dom;
    const block = native.firstElementChild as HTMLElement | null;
    if (!block) throw new Error("Missing block DOM.");
    return { attrs, block };
}

export async function acceptAgentBlock(id: string, extraClearIds: string[] = []) {
    const { attrs, block } = await readAgentBlock(id);
    if (block && deletedEditable(block, attrs[BEFORE_AGENT])) {
        const deleted = await fetchSyncPost("/api/block/deleteBlock", { id });
        if (deleted.code !== 0) throw new Error(deleted.msg || "Could not delete block.");
        if (extraClearIds.length) await clearBeforeAttr(extraClearIds);
    } else await clearBeforeAttr([id, ...extraClearIds]);
}

type NativeTitle = IProtyle["title"] & { flushPendingInput?(): Promise<void> };

export async function revertAgentBlock(id: string, extraClearIds: string[] = [], title?: NativeTitle): Promise<{ deleted: boolean }> {
    const attrs = await freshAttrs(id);
    const before = attrs[BEFORE_AGENT];
    if (!before) throw new Error("Block has no pre-agent text.");
    if (before === NEW_BLOCK) {
        const deleted = await fetchSyncPost(attrs.type === "doc" ? "/api/filetree/removeDocByID" : "/api/block/deleteBlock", { id });
        if (deleted.code !== 0) throw new Error(deleted.msg || "Could not delete block.");
        if (extraClearIds.length) await clearBeforeAttr(extraClearIds);
        return { deleted: true };
    }
    if (attrs.type === "doc") {
        if (title?.element.dataset.nodeId === id) await title.flushPendingInput?.();
        const renamed = await fetchSyncPost("/api/filetree/renameDocByID", { id, title: before });
        if (renamed.code !== 0) throw new Error(renamed.msg || "Could not revert document title.");
        await clearBeforeAttr([id, ...extraClearIds]);
        if (title?.element.dataset.nodeId === id) title.setTitle(before);
        return { deleted: false };
    }
    const domResp = await fetchSyncPost("/api/block/getBlockDOM", { id });
    if (domResp.code !== 0 || !domResp.data?.dom) throw new Error(domResp.msg || "Block no longer exists.");
    const native = document.createElement("div");
    native.innerHTML = domResp.data.dom;
    const current = native.firstElementChild!;
    if (current.getAttribute("data-type") === "NodeParagraph") {
        throw new Error("This older edit has no saved revision. Copy the previous text from the preview to restore it manually.");
    }
    const block = document.createElement("div");
    block.setAttribute("data-node-id", id);
    block.setAttribute("data-type", "NodeParagraph");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    editable.textContent = before;
    block.append(editable);
    const item = /^(NodeListItem|NodeTabItem)$/.test(current.getAttribute("data-type") ?? "");
    if (item) {
        block.removeAttribute("data-node-id");
        current.replaceChildren(block);
    }
    const updated = await fetchSyncPost("/api/block/updateBlock", { id, dataType: "dom", data: (item ? current : block).outerHTML });
    if (updated.code !== 0) throw new Error(updated.msg || "Could not revert block.");
    const restored: Record<string, string> = { [BEFORE_AGENT]: "" };
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "id" && key !== "updated" && key !== "tabs-active-id" && key !== BEFORE_AGENT) restored[key] = value.replace(/\n/g, "_esc_newline_");
    }
    const result = await fetchSyncPost("/api/attr/setBlockAttrs", { id, attrs: restored });
    if (result.code !== 0) throw new Error(result.msg || "Block reverted; could not restore attributes.");
    if (extraClearIds.length) await clearBeforeAttr(extraClearIds);
    return { deleted: false };
}
