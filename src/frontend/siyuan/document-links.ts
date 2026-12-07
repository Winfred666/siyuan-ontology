import type { VaultNode, VaultGraph } from "../../contracts/vault-graph";

export function markdownLinks(documents: readonly Pick<VaultNode, "id" | "label">[]): string {
    return [...new Map(documents.map(node => [node.id, node])).values()].map(node =>
        `[${node.label.replace(/\\/g, "\\\\").replace(/[\[\]]/g, "\\$&").replace(/[\r\n]+/g, " ")}](siyuan://blocks/${node.id})`).join("\n");
}

export async function copyDocumentLinks(readGraph: () => Promise<Pick<VaultGraph, "nodes">>, ids: string | readonly string[]): Promise<void> {
    const { nodes } = await readGraph();
    const labels = new Map(nodes.map(node => [node.id, node.label]));
    const documents = (typeof ids === "string" ? [ids] : ids).map(id => ({ id, label: labels.get(id) ?? id }));
    await navigator.clipboard.writeText(markdownLinks(documents));
}

export function dragDocumentLinks(documents: readonly Pick<VaultNode, "id" | "label">[], transfer: DataTransfer): void {
    const markdown = markdownLinks(documents);
    transfer.setData("text/plain", markdown);
    transfer.setData("text/markdown", markdown);
    transfer.setData("text/html", [...new Map(documents.map(node => [node.id, node])).values()].map(node =>
        `<a href="siyuan://blocks/${node.id}">${node.label.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</a>`).join("<br>"));
    transfer.effectAllowed = "copyMove";
}
