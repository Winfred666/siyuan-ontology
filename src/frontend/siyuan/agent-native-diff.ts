import { BEFORE_AGENT, NEW_BLOCK, deletedLabel, isDeletedBlock } from "./agent-snapshot";
import { diffText, type CharRange } from "./agent-text-diff";

export const PENDING_BLOCKS = `[data-node-id][${BEFORE_AGENT}]:not([${BEFORE_AGENT}=""]):not(.protyle-wysiwyg__embed *)`;
export const MODIFIED_BLOCKS = `${PENDING_BLOCKS}:not([${BEFORE_AGENT}="${NEW_BLOCK}"])`;

export function syncDeletedBlocks(editor: HTMLElement, enabled = true) {
    for (const block of editor.querySelectorAll<HTMLElement>(`${PENDING_BLOCKS},[data-ontology-deleted-label]`)) {
        const deleted = enabled && isDeletedBlock(block);
        const editable = block.querySelector<HTMLElement>(":scope > [contenteditable]");
        if (deleted) {
            block.setAttribute("data-ontology-deleted-label", deletedLabel(block.getAttribute(BEFORE_AGENT)!));
            block.setAttribute("contenteditable", "false");
            editable?.setAttribute("contenteditable", "false");
        } else if (block.hasAttribute("data-ontology-deleted-label")) {
            block.removeAttribute("data-ontology-deleted-label");
            block.removeAttribute("contenteditable");
            editable?.setAttribute("contenteditable", "true");
        }
    }
}

interface TextSegment {
    node: Text;
    nodeOffset: number;
    start: number;
    end: number;
}

interface HighlightHost {
    CSS?: { highlights?: { set(name: string, value: unknown): void; delete(name: string): void } };
    Highlight?: new (...ranges: Range[]) => unknown;
}

export function placeInContent(content: HTMLElement, element: HTMLElement, x: number, y: number) {
    const parent = element.offsetParent instanceof HTMLElement ? element.offsetParent : content;
    const origin = parent.getBoundingClientRect();
    element.style.left = `${x - origin.left - parent.clientLeft + parent.scrollLeft}px`;
    element.style.top = `${y - origin.top - parent.clientTop + parent.scrollTop}px`;
}

export function collectEditableText(block: HTMLElement) {
    const selector = block.matches(".protyle-title") ? ".protyle-title__input" : '[contenteditable="true"]';
    const editables = block.querySelectorAll<HTMLElement>(selector);
    const segments: TextSegment[] = [];
    const parts: string[] = [];
    let length = 0;
    const visit = (node: Node) => {
        if (node instanceof Element && node.getAttribute("contenteditable") === "false") return;
        if (node.nodeType === 3) {
            const textNode = node as Text;
            const raw = textNode.data ?? "";
            let pos = 0;
            while (pos < raw.length) {
                const zw = raw.slice(pos).search(/[\u200b\u2060]/);
                const end = zw === -1 ? raw.length : pos + zw;
                if (end > pos) {
                    const chunk = raw.slice(pos, end);
                    segments.push({ node: textNode, nodeOffset: pos, start: length, end: length + chunk.length });
                    parts.push(chunk);
                    length += chunk.length;
                }
                pos = end + 1;
            }
            return;
        }
        if (node instanceof Element && node.tagName === "BR") {
            parts.push("\n");
            length += 1;
        }
        for (const child of node.childNodes ?? []) visit(child);
    };
    editables.forEach(editable => {
        if (length > 0) {
            parts.push("\n");
            length += 1;
        }
        visit(editable);
    });
    return { text: parts.join(""), segments };
}

function buildRanges(doc: Document, segments: TextSegment[], charRanges: [number, number][]) {
    if (typeof doc.createRange !== "function" || !segments.length || !charRanges.length) return [];
    const ranges: Range[] = [];
    for (const [start, end] of charRanges) {
        const first = segments.find(seg => seg.end > start);
        let last: TextSegment | undefined;
        for (let i = segments.length - 1; i >= 0; --i) {
            if (segments[i].start < end) { last = segments[i]; break; }
        }
        if (!first || !last) continue;
        const range = doc.createRange();
        range.setStart(first.node, first.nodeOffset + Math.max(0, start - first.start));
        range.setEnd(last.node, last.nodeOffset + Math.min(last.end - last.start, end - last.start));
        ranges.push(range);
    }
    return ranges;
}

export function renderOldPreview(doc: Document, strip: HTMLElement, text: string, removed: CharRange[]) {
    strip.textContent = "";
    let offset = 0;
    for (const [start, end] of removed) {
        strip.append(doc.createTextNode(text.slice(offset, start)));
        const del = doc.createElement("span");
        del.className = "ontology-agent-del";
        del.textContent = text.slice(start, end);
        strip.append(del);
        offset = end;
    }
    strip.append(doc.createTextNode(text.slice(offset)));
}

export function syncHighlights(editorHighlights: Map<HTMLElement, Range[]>) {
    const host = globalThis as unknown as HighlightHost;
    const registry = host.CSS?.highlights;
    const HighlightCtor = host.Highlight;
    if (!registry || !HighlightCtor) return;
    const all = [...editorHighlights.values()].flat().filter(range =>
        range.startContainer.parentElement?.closest(".protyle-title")?.getClientRects().length !== 0,
    );
    if (all.length) registry.set("ontology-agent-added", new HighlightCtor(...all));
    else registry.delete("ontology-agent-added");
}

export function highlightChanges(editor: HTMLElement, title?: HTMLElement, titleBefore?: string) {
    const ranges: Range[] = [];
    const add = (block: HTMLElement, before: string) => {
        const { text, segments } = collectEditableText(block);
        const added: CharRange[] = before === NEW_BLOCK ? [[0, text.length]] : diffText(before, text).added;
        ranges.push(...buildRanges(editor.ownerDocument, segments, added));
    };
    if (title && titleBefore) add(title, titleBefore);
    for (const block of editor.querySelectorAll<HTMLElement>(PENDING_BLOCKS)) {
        const before = block.getAttribute(BEFORE_AGENT);
        if (!before || before === NEW_BLOCK || block.querySelector(MODIFIED_BLOCKS)) continue;
        add(block, before);
    }
    return ranges;
}
