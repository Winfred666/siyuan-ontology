export type ResolveNodeIdFromText = (text: string) => Promise<string | null> | string | null;

export function listenForCanvasPaste(document: Document, isActive: () => boolean,
    resolveNodeIdFromText: ResolveNodeIdFromText, focusNode: (id: string) => void) {
    let listening = true;
    const paste = (event: ClipboardEvent) => {
        if (event.defaultPrevented || !isActive() || document.hidden) return;
        if (event.composedPath().some(target => target instanceof Element &&
            target.closest('input, textarea, select, [contenteditable="true"]'))) return;
        const text = event.clipboardData?.getData("text/plain");
        if (!text) return;
        const focus = (id: string | null) => {
            if (id === null || !listening || !isActive() || document.hidden || event.defaultPrevented) return;
            event.preventDefault();
            focusNode(id);
        };
        try {
            const resolved = resolveNodeIdFromText(text);
            if (resolved instanceof Promise) void resolved.then(focus).catch(() => {});
            else focus(resolved);
        } catch { /* A failed resolution leaves the paste untouched. */ }
    };
    document.addEventListener("paste", paste);
    return () => { listening = false; document.removeEventListener("paste", paste); };
}
