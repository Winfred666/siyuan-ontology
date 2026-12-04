import type { LintDocument } from "../../front/fgeneral/vault-lint";

interface Proposal {
    id?: string;
    parentID?: string;
    previousID?: string;
    nextID?: string;
    dataType?: string;
    data?: string;
    attrs?: Record<string, string>;
}

export type NativeRead = <T>(route: string, data: object) => Promise<T>;

function block(root: DocumentFragment, id: string): Element {
    const found = [...root.querySelectorAll("[data-node-id]")].find(node => node.getAttribute("data-node-id") === id);
    if (!found) throw new Error("Could not locate the proposed block in the full document.");
    return found;
}

export async function proposedLintDocument(route: string, proposal: Proposal, read: NativeRead): Promise<LintDocument> {
    const anchor = route.endsWith("insertBlock") ? proposal.previousID || proposal.nextID || proposal.parentID
        : proposal.id || proposal.parentID;
    if (!anchor) throw new Error("Missing target block ID.");
    const info = await read<{ rootID: string }>("/api/block/getBlockInfo", { id: anchor });
    const id = info.rootID;
    if (!id) throw new Error("Could not resolve the proposed document.");
    const [content, attrs] = await Promise.all([
        read<{ dom: string }>("/api/block/getBlockDOM", { id }),
        read<Record<string, string>>("/api/attr/getBlockAttrs", { id }),
    ]);
    if (typeof content.dom !== "string") throw new Error("Could not read the full document.");
    const lute = window.Lute.New();
    lute.SetTextMark(true);
    lute.SetBlockRef(true);
    lute.SetSuperBlock(true);
    lute.SetKramdownIAL(true);
    const template = document.createElement("template");
    template.innerHTML = content.dom;
    const tree = template.content;
    let nodeType = attrs["custom-type"] || undefined;
    if (route.endsWith("setBlockAttrs")) {
        if (proposal.id === id && proposal.attrs && "custom-type" in proposal.attrs) {
            nodeType = proposal.attrs["custom-type"] || undefined;
        }
        if (proposal.id !== id) {
            const target = block(tree, proposal.id ?? "");
            for (const [name, value] of Object.entries(proposal.attrs ?? {})) target.setAttribute(name, value);
        }
    } else {
        if (typeof proposal.data !== "string" || !["markdown", "dom"].includes(proposal.dataType ?? "")) {
            throw new Error("Expected markdown or dom block data.");
        }
        const addition = document.createElement("template");
        addition.innerHTML = proposal.dataType === "markdown" ? lute.Md2BlockDOM(proposal.data) : proposal.data;
        if (route.endsWith("updateBlock")) {
            if (proposal.id === id) tree.replaceChildren(addition.content);
            else block(tree, proposal.id ?? "").replaceWith(addition.content);
        } else if (route.endsWith("insertBlock") && proposal.previousID) {
            block(tree, proposal.previousID).after(addition.content);
        } else if (route.endsWith("insertBlock") && proposal.nextID) {
            block(tree, proposal.nextID).before(addition.content);
        } else {
            const parent = proposal.parentID === id ? tree : block(tree, proposal.parentID ?? "");
            const first = parent.querySelector('[data-node-id]');
            if (!route.endsWith("appendBlock") && first?.parentNode === parent) first.before(addition.content);
            else if (!route.endsWith("appendBlock")) parent.prepend(addition.content);
            else {
                const children = [...parent.children].filter(child => child.hasAttribute("data-node-id"));
                const last = children[children.length - 1];
                if (last) last.after(addition.content);
                else parent.append(addition.content);
            }
        }
    }
    const links = new Set<string>();
    for (const node of tree.querySelectorAll('[data-type~="block-ref"], [data-href], a[href]')) {
        if (node.closest('[data-type="NodeCodeBlock"]')) continue;
        const value = node.getAttribute("data-href") || node.getAttribute("href") || node.getAttribute("data-id");
        if (value) links.add(value);
    }
    return { id, nodeType, body: lute.BlockDOM2StdMd(template.innerHTML).trim(), links: [...links] };
}
