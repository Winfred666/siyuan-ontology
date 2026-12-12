export interface AgentBlock { id: string; parent?: string; kind: string; visible: string; excluded: boolean; media: boolean }

export function nativeText(value: string) {
    const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
    return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, key: string) => {
        if (!key.startsWith("#")) return entities[key.toLowerCase()] ?? match;
        const code = key[1].toLowerCase() === "x" ? parseInt(key.slice(2), 16) : Number(key.slice(1));
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";
    });
}

export function inspectAgentDOM(dom: string): Map<string, AgentBlock> {
    const blocks = new Map<string, AgentBlock>();
    const stack: { tag: string; id?: string; editable: boolean; excluded: boolean }[] = [];
    const owners = () => [...new Set(stack.map(entry => entry.id))].flatMap(id => id && blocks.has(id) ? [blocks.get(id)!] : []);
    const tokens: string[] = [];
    for (let offset = 0; offset < dom.length;) {
        const tag = dom.indexOf("<", offset);
        const end = tag === offset ? dom.indexOf(dom.startsWith("<!--", offset) ? "-->" : ">", offset) : tag;
        const next = end < 0 ? dom.length : tag === offset ? end + (dom.startsWith("<!--", offset) ? 3 : 1) : end;
        tokens.push(dom.slice(offset, next)); offset = next;
    }
    for (const token of tokens) {
        if (token.startsWith("<!--")) continue;
        if (!token.startsWith("<")) {
            if (stack[stack.length - 1]?.editable) for (const block of owners()) block.visible += nativeText(token).replace(/[\u200b\u2060]/g, "");
            continue;
        }
        const tag = /^<\/?([\w-]+)/.exec(token)?.[1]?.toLowerCase();
        if (!tag) continue;
        if (token.startsWith("</")) {
            let index = stack.length - 1;
            while (index >= 0 && stack[index].tag !== tag) index--;
            if (index >= 0) stack.splice(index);
            continue;
        }
        const attrs = Object.fromEntries([...token.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
            .map(([, name, double, single]) => [name, nativeText(double ?? single)] as const));
        const parent = stack[stack.length - 1];
        const id = attrs["data-node-id"] ?? parent?.id;
        const editable = attrs.contenteditable ? attrs.contenteditable === "true" : parent?.editable ?? false;
        const excluded = !!parent?.excluded || attrs["data-type"] === "NodeCodeBlock"
            || ["openui", "ontology/openui"].includes(attrs["data-info"]) || ["pre", "code"].includes(tag);
        if (attrs["data-node-id"]) blocks.set(id, { id, parent: parent?.id, kind: attrs["data-type"] ?? "", visible: "", excluded, media: false });
        if (attrs.contenteditable === "true") for (const block of owners()) if (block.visible) block.visible += "\n";
        if (editable && tag === "br") for (const block of owners()) block.visible += "\n";
        if (editable && (["img", "iframe", "video", "audio", "input", "svg"].includes(tag) || attrs["data-type"] && !attrs["data-node-id"])) {
            for (const block of owners()) block.media = true;
        }
        if (!/^(br|hr|img|input|meta|link|wbr|source|area|base|embed|param|track|col)$/.test(tag)) stack.push({ tag, id, editable, excluded });
    }
    return blocks;
}

export function softLint(blocks: AgentBlock[], blockLimit = 20) {
    const leaves = blocks.filter(block => !/^(NodeDocument|NodeList|NodeListItem|NodeBlockquote|NodeSuperBlock|NodeTabs|NodeTabItem|NodeMindmap|NodeMindmapItem)$/.test(block.kind)
        && (!block.excluded || block.kind === "NodeCodeBlock") && block.kind !== "NodeCustomBlock");
    const warnings: { kind: string; block?: string; count?: number; limit?: number }[] = [];
    for (const block of leaves) if (!block.excluded) {
        let count = 0, word = false;
        for (const char of block.visible) {
            const code = char.codePointAt(0)!;
            const cjk = code >= 0x3400 && code <= 0x4dbf || code >= 0x4e00 && code <= 0x9fff || code >= 0xf900 && code <= 0xfaff
                || code >= 0x3040 && code <= 0x30ff || code >= 0xac00 && code <= 0xd7af || code >= 0x20000 && code <= 0x323af;
            const letter = char.toUpperCase() !== char.toLowerCase() || /[0-9_]/.test(char);
            if (cjk) { count++; word = false; }
            else if (letter) { if (!word) count++; word = true; }
            else word = false;
        }
        if (count > 100) warnings.push({ kind: "prose-length", block: block.id, count, limit: 100 });
        if (block.kind === "NodeParagraph" && block.visible.includes("\n")) warnings.push({ kind: "multiline-paragraph", block: block.id });
    }
    if (blockLimit > 0 && leaves.length > blockLimit) warnings.push({ kind: "document-block-count", count: leaves.length, limit: blockLimit });
    return warnings;
}
