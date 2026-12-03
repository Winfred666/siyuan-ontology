import type { CanvasLinkActions } from "../../contracts/canvas-session";
import type { CanvasNode } from "../../contracts/document";
import { documentId } from "./documents";

function presentLink(node: CanvasNode) {
    const label = node.url ?? "";
    return { label, canOpen: node.type === "link" && /^(https?:\/\/|siyuan:\/\/blocks\/)/i.test(label) };
}

export const canvasLinks: CanvasLinkActions = {
    presentLink,
    openLink(node) {
        const link = presentLink(node);
        if (link.canOpen) window.open(link.label, "_blank", "noopener,noreferrer");
    },
};

export function createCanvasLinks(openDocument: (id: string) => void): CanvasLinkActions {
    return {
        presentLink,
        openLink(node) {
            const id = node.type === "link" ? documentId(node.url ?? "") : undefined;
            if (id) openDocument(id);
            else canvasLinks.openLink(node);
        },
    };
}
