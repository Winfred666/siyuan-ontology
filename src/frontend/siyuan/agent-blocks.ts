import { getAllModels, showMessage, type IEventBusMap, type Plugin } from "siyuan";

import { collectEditableText, highlightChanges, PENDING_BLOCKS, placeInContent, renderOldPreview, syncHighlights } from "./agent-native-diff";
import { BEFORE_AGENT, NEW_BLOCK, clearBeforeAttr, revertAgentBlock } from "./agent-snapshot";
import { diffText } from "./agent-text-diff";

const uriFor = (block: Element) => {
    const uri = block.getAttribute("custom-agent-uri")?.trim() ?? "";
    return /^[a-z][a-z0-9+.-]*:/i.test(uri) && !/^(javascript|data|vbscript):/i.test(uri) ? uri : "";
};

export function openAgentUri(uri: string, openOpenUiUri: (uri: string) => boolean) {
    if (/^openui:\/\//i.test(uri)) { openOpenUiUri(uri); return; }
    const host = window as Window & { require?: (name: string) => { shell: { openExternal(uri: string): Promise<void> } } };
    if (host.require) {
        void host.require("electron").shell.openExternal(uri).catch(reason => showMessage(String(reason), 5000, "error"));
    } else window.open(uri, "_blank", "noopener,noreferrer");
}

export function registerAgentBlocks(plugin: Plugin, openOpenUiUri: (uri: string) => boolean) {
    let active = true;
    const editors = new Map<HTMLElement, { refresh: () => void; dispose: () => void }>();
    const editorHighlights = new Map<HTMLElement, Range[]>();

    let hideCurrent: (() => void) | undefined;
    const mount = (editor: HTMLElement) => {
        const mounted = editors.get(editor);
        if (mounted) {
            mounted.refresh();
            return;
        }
        const content = editor.closest<HTMLElement>(".protyle-content");
        if (!content) return;
        const doc = editor.ownerDocument;
        const controls = doc.createElement("div");
        controls.className = "okf-agent-controls";
        const confirmBtn = doc.createElement("button");
        confirmBtn.type = "button";
        confirmBtn.className = "okf-agent-confirm";
        confirmBtn.title = "Confirm changes";
        confirmBtn.setAttribute("aria-label", confirmBtn.title);
        confirmBtn.innerHTML = '<svg aria-hidden="true"><use href="#iconCheck"></use></svg>';
        const revertBtn = doc.createElement("button");
        revertBtn.type = "button";
        revertBtn.className = "okf-agent-revert";
        revertBtn.title = "Revert changes";
        revertBtn.setAttribute("aria-label", revertBtn.title);
        revertBtn.innerHTML = '<svg aria-hidden="true"><use href="#iconUndo"></use></svg>';
        const preview = doc.createElement("div");
        preview.className = "okf-agent-old-preview";
        preview.setAttribute("contenteditable", "false");
        preview.setAttribute("role", "note");
        preview.setAttribute("aria-label", "Previous text before agent edit");
        const actions = doc.createElement("div");
        actions.className = "okf-agent-actions";
        actions.append(confirmBtn, revertBtn);
        controls.append(actions);
        controls.hidden = true;
        content.append(controls);

        let alive = true, frame = 0, busy = false, signature = "";
        let point: { x: number; y: number } | undefined, target: HTMLElement | undefined;

        const find = (node: Node | null): HTMLElement | undefined => {
            const element = node instanceof Element ? node : node?.parentElement;
            const block = element?.closest<HTMLElement>(PENDING_BLOCKS);
            return block?.closest(".protyle-wysiwyg") === editor ? block : undefined;
        };

        const hide = () => { controls.hidden = true; preview.remove(); };
        const render = () => {
            cancelAnimationFrame(frame);
            frame = 0;
            if (!alive) return;
            const viewport = content.getBoundingClientRect();
            editorHighlights.set(editor, highlightChanges(editor));
            syncHighlights(editorHighlights);

            const underPointer = point ? doc.elementFromPoint(point.x, point.y) : null;
            const retained = target && find(editor.querySelector(`[data-node-id="${target.dataset.nodeId}"]`));
            const inside = (element: Node | null) => !!element && controls.contains(element);
            const hovered = inside(underPointer) ? retained : find(underPointer);
            const focused = inside(doc.activeElement) ? retained
                : editor.contains(doc.activeElement) ? find(doc.getSelection()?.focusNode ?? doc.activeElement) : undefined;
            target = hovered || focused || undefined;
            if (!target) { hide(); return; }
            const rect = target.getBoundingClientRect();
            if (rect.bottom <= viewport.top || rect.top >= viewport.bottom || !rect.width || !rect.height) { hide(); return; }
            if (hideCurrent !== hide) hideCurrent?.();
            hideCurrent = hide;
            controls.hidden = false;
            const before = target.getAttribute(BEFORE_AGENT) ?? "";
            if (before === NEW_BLOCK) preview.remove();
            else {
                const live = collectEditableText(target).text;
                const next = `${before}\0${live}`;
                if (signature !== next) { renderOldPreview(doc, preview, before, diffText(before, live).removed); signature = next; }
                preview.dataset.blockId = target.dataset.nodeId;
                controls.prepend(preview);
            }
            controls.style.width = before === NEW_BLOCK ? "max-content" : `${Math.min(380, rect.width, viewport.width - 16)}px`;
            const width = controls.offsetWidth || 180, height = controls.offsetHeight || 26;
            const x = Math.max(viewport.left, Math.min(rect.left, viewport.right - width));
            const attr = target.querySelector(".protyle-attr")?.getBoundingClientRect();
            const top = attr && attr.left < x + width && attr.right > x ? Math.min(rect.top, attr.top) : rect.top;
            placeInContent(content, controls, x, rect.bottom + height <= viewport.bottom ? rect.bottom : top - height);
        };

        const refresh = () => { if (alive && !frame) frame = requestAnimationFrame(render); };
        const move = (event: PointerEvent) => { point = { x: event.clientX, y: event.clientY }; refresh(); };
        const leave = () => { point = undefined; refresh(); };
        const preserveSelection = (event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); };

        const reflect = (ids: string[], value: string) => {
            for (const id of ids) {
                for (const root of editors.keys()) {
                    for (const block of root.querySelectorAll(`[data-node-id="${id}"]`)) block.setAttribute(BEFORE_AGENT, value);
                }
            }
            refresh();
        };

        const pendingAncestorsToClear = (block: HTMLElement) => {
            const ids: string[] = [];
            let cur = block.parentElement?.closest<HTMLElement>("[data-node-id]");
            while (cur && cur.closest(".protyle-wysiwyg") === editor) {
                const attr = cur.getAttribute(BEFORE_AGENT);
                const curId = cur.dataset.nodeId;
                if (attr && curId) {
                    const others = [...cur.querySelectorAll<HTMLElement>(PENDING_BLOCKS)].filter(
                        d => d !== block && !block.contains(d) && !d.contains(block) && !ids.includes(d.dataset.nodeId ?? ""),
                    );
                    if (!others.length) ids.push(curId);
                }
                cur = cur.parentElement?.closest<HTMLElement>("[data-node-id]");
            }
            return ids;
        };

        const setBusy = (state: boolean) => {
            busy = state;
            confirmBtn.disabled = state;
            revertBtn.disabled = state;
        };

        const onConfirm = async (event: MouseEvent) => {
            preserveSelection(event);
            const block = target;
            const id = block?.dataset.nodeId;
            if (!id || busy || !block?.getAttribute(BEFORE_AGENT)) return;
            setBusy(true);
            try {
                const extra = pendingAncestorsToClear(block);
                const clearing = [id, ...extra];
                await clearBeforeAttr(clearing);
                if (alive && active) reflect(clearing, "");
            } catch (reason) { if (alive) showMessage(String(reason), 5000, "error"); }
            finally { setBusy(false); refresh(); }
        };

        const onRevert = async (event: MouseEvent) => {
            preserveSelection(event);
            const block = target;
            const id = block?.dataset.nodeId;
            if (!id || busy || !block?.getAttribute(BEFORE_AGENT)) return;
            setBusy(true);
            try {
                const extra = pendingAncestorsToClear(block);
                await revertAgentBlock(id, extra);
                if (alive && active) reflect([id, ...extra], "");
            } catch (reason) { if (alive) showMessage(String(reason), 5000, "error"); }
            finally { setBusy(false); refresh(); }
        };

        const observer = new MutationObserver(refresh);
        observer.observe(editor, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [BEFORE_AGENT] });
        content.addEventListener("pointermove", move);
        content.addEventListener("pointerleave", leave);
        content.addEventListener("scroll", refresh);
        content.addEventListener("focusin", refresh);
        content.addEventListener("focusout", refresh);
        doc.addEventListener("selectionchange", refresh);
        controls.addEventListener("mousedown", preserveSelection);
        confirmBtn.addEventListener("click", onConfirm);
        revertBtn.addEventListener("click", onRevert);
        editors.set(editor, {
            refresh,
            dispose() {
                alive = false;
                cancelAnimationFrame(frame);
                observer.disconnect();
                content.removeEventListener("pointermove", move);
                content.removeEventListener("pointerleave", leave);
                content.removeEventListener("scroll", refresh);
                content.removeEventListener("focusin", refresh);
                content.removeEventListener("focusout", refresh);
                doc.removeEventListener("selectionchange", refresh);
                controls.removeEventListener("mousedown", preserveSelection);
                confirmBtn.removeEventListener("click", onConfirm);
                revertBtn.removeEventListener("click", onRevert);
                editorHighlights.delete(editor);
                syncHighlights(editorHighlights);
                if (hideCurrent === hide) hideCurrent = undefined;
                controls.remove();
                target = undefined;
            },
        });
        refresh();
    };

    const loaded = ({ detail }: CustomEvent<IEventBusMap["loaded-protyle-static"]>) => {
        for (const [editor, view] of editors) if (!editor.isConnected) { view.dispose(); editors.delete(editor); }
        const editor = detail.protyle.wysiwyg?.element;
        if (editor) mount(editor);
    };
    const destroyed = ({ detail }: CustomEvent<IEventBusMap["destroy-protyle"]>) => {
        const editor = detail.protyle.wysiwyg?.element;
        if (!editor) return;
        editors.get(editor)?.dispose();
        editors.delete(editor);
    };
    const menu = ({ detail }: CustomEvent<IEventBusMap["click-blockicon"]>) => {
        if (detail.blockElements.length !== 1) return;
        const uri = uriFor(detail.blockElements[0]);
        if (uri) detail.menu.addItem({ icon: "iconLink", label: "Open agent source", click() { if (active) openAgentUri(uri, openOpenUiUri); } });
    };
    const events = ["loaded-protyle-static", "loaded-protyle-dynamic", "switch-protyle"] as const;
    for (const event of events) plugin.eventBus.on(event, loaded);
    plugin.eventBus.on("destroy-protyle", destroyed);
    plugin.eventBus.on("click-blockicon", menu);
    for (const model of getAllModels().editor) {
        const editor = model.editor.protyle.wysiwyg?.element;
        if (editor) mount(editor);
    }
    return () => {
        active = false;
        for (const event of events) plugin.eventBus.off(event, loaded);
        plugin.eventBus.off("destroy-protyle", destroyed);
        plugin.eventBus.off("click-blockicon", menu);
        for (const view of editors.values()) view.dispose();
        editors.clear();
        editorHighlights.clear();
        syncHighlights(editorHighlights);
    };
}
