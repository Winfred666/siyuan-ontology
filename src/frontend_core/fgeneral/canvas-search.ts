import type { Rect, XYPosition } from "@xyflow/react";

export function canvasMatches(nodes: readonly { id: string; label: string }[], query: string,
    origin: XYPosition, bounds: (id: string) => Rect): string[] {
    const term = query.trim().toLowerCase();
    return term ? nodes.filter(node => [node.label, node.id].some(text => text.toLowerCase().includes(term)))
        .map(node => {
            const rect = bounds(node.id);
            return { id: node.id, distance: (rect.x + rect.width / 2 - origin.x) ** 2 + (rect.y + rect.height / 2 - origin.y) ** 2 };
        }).sort((a, b) => a.distance - b.distance).map(node => node.id) : [];
}

export function nextCanvasMatch(matches: readonly string[], current?: string): string | undefined {
    return matches[(matches.indexOf(current ?? "") + 1) % matches.length];
}

export function listenForCanvasKeys(surface: HTMLElement, isActive: () => boolean, open: () => void, escape: () => void) {
    const keydown = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.isComposing || !isActive() || surface.ownerDocument.hidden) return;
        if (event.composedPath().some(target => target instanceof Element &&
            target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [data-canvas-editor]') && !target.closest(".ontology-canvas-search"))) return;
        const find = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f";
        const deselect = event.key === "Escape" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
        if (!find && !deselect) return;
        event.preventDefault();
        event.stopPropagation();
        if (find) open(); else escape();
    };
    surface.addEventListener("keydown", keydown, { capture: true });
    return () => surface.removeEventListener("keydown", keydown, { capture: true });
}
