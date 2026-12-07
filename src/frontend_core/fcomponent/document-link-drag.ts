import { createContext } from "react";
import type { VaultNode } from "../../contracts/vault-graph";

export const DocumentLinkDrag = createContext<((ids: readonly string[], transfer: DataTransfer) => void) | undefined>(undefined);

export function selectedDocumentIds(nodes: readonly {
    selected?: boolean; hidden?: boolean;
    data: { record: Pick<VaultNode, "id" | "hasDocument">; masked?: boolean };
}[]): string[] {
    const selected = nodes.filter(node => node.selected && !node.hidden && !node.data.masked && node.data.record.hasDocument !== false);
    return [...new Set(selected.map(node => node.data.record.id))];
}

export function documentDragIds(nodes: Parameters<typeof selectedDocumentIds>[0], sourceId: string): string[] {
    const selected = selectedDocumentIds(nodes);
    return selected.includes(sourceId) ? selected : [sourceId];
}
