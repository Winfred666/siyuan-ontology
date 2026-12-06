export function listenForCanvasCopy(surface: HTMLElement, isActive: () => boolean, selectedNodeId: () => string | undefined,
    copyNodeUri: (id: string) => Promise<void>, reportError: (error: unknown) => void) {
    const keydown = (event: KeyboardEvent) => {
        const document = surface.ownerDocument;
        if (event.defaultPrevented || event.isComposing || !isActive() || document.hidden ||
            !surface.contains(document.activeElement) || !(event.metaKey || event.ctrlKey) ||
            event.altKey || event.shiftKey || event.key.toLowerCase() !== "c") return;
        if (event.composedPath().some(target => target instanceof Element &&
            target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [data-canvas-editor]')) ||
            document.getSelection()?.isCollapsed === false) return;
        const id = selectedNodeId();
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        try { void copyNodeUri(id).catch(reportError); }
        catch (error) { reportError(error); }
    };
    surface.addEventListener("keydown", keydown, { capture: true });
    return () => surface.removeEventListener("keydown", keydown, { capture: true });
}
