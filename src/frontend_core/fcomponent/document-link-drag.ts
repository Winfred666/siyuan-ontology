import { createContext, useContext, useMemo } from "react";
import type { VaultNode } from "../../contracts/vault-graph";

export const CanvasDragEnabled = createContext(false);
export const DocumentLinkDrag = createContext<((documents: readonly Pick<VaultNode, "id" | "label">[], transfer: DataTransfer) => void) | undefined>(undefined);

export function selectedDocumentIds(nodes: readonly {
    selected?: boolean; hidden?: boolean;
    data: { record: Pick<VaultNode, "id" | "hasDocument">; masked?: boolean };
}[]): string[] {
    const selected = nodes.filter(node => node.selected && !node.hidden && !node.data.masked && node.data.record.hasDocument !== false);
    return [...new Set(selected.map(node => node.data.record.id))];
}

export function useDocumentDragExport() {
    const write = useContext(DocumentLinkDrag);
    return useMemo(() => write ? (nodes: readonly { data: { record: Pick<VaultNode, "id" | "label" | "hasDocument"> } }[], transfer: DataTransfer) => {
        write(nodes.filter(node => node.data.record.hasDocument !== false).map(node => node.data.record), transfer);
    } : undefined, [write]);
}
