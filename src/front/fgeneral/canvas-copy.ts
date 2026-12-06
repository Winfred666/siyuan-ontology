export function canCopyCanvasNode(active: boolean, editable: boolean, collapsed: boolean, id?: string): id is string {
    return active && !editable && collapsed && !!id;
}

export function listenForCanvasCopy(surface: HTMLElement, isActive: () => boolean, selectedNodeId: () => string | undefined,
    copyNodeUri: (id: string) => Promise<void>, reportError: (error: unknown) => void) {
    const copy = (event: ClipboardEvent) => {
        const id = selectedNodeId();
        const editable = event.composedPath().some(target => target instanceof Element &&
            target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [data-canvas-editor]'));
        if (!canCopyCanvasNode(!event.defaultPrevented && isActive(), editable,
            surface.ownerDocument.getSelection()?.isCollapsed !== false, id)) return;
        event.preventDefault();
        void Promise.resolve().then(() => copyNodeUri(id)).catch(reportError);
    };
    surface.addEventListener("copy", copy);
    return () => surface.removeEventListener("copy", copy);
}
