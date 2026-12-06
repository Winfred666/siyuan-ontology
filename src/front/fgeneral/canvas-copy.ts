export function canCopyCanvasNodes(active: boolean, editable: boolean, collapsed: boolean, ids: readonly string[]): boolean {
    return active && !editable && collapsed && ids.length > 0;
}

export function listenForCanvasCopy(surface: HTMLElement, isActive: () => boolean, selectedNodeIds: () => readonly string[],
    copyNodeUris: (ids: readonly string[]) => Promise<void>, reportError: (error: unknown) => void) {
    const copy = (event: ClipboardEvent) => {
        const ids = selectedNodeIds();
        const editable = event.composedPath().some(target => target instanceof Element &&
            target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [data-canvas-editor]'));
        if (!canCopyCanvasNodes(!event.defaultPrevented && isActive(), editable,
            surface.ownerDocument.getSelection()?.isCollapsed !== false, ids)) return;
        event.preventDefault();
        void Promise.resolve().then(() => copyNodeUris(ids)).catch(reportError);
    };
    surface.addEventListener("copy", copy);
    return () => surface.removeEventListener("copy", copy);
}
