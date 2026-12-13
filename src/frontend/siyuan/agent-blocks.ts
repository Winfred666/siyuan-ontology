import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Check, ListChecks, Link, Undo2 } from "lucide-react";
import { fetchSyncPost, getAllModels, showMessage, type IEventBusMap, type IProtyle, type Plugin } from "siyuan";

import { collectEditableText, highlightChanges, MODIFIED_BLOCKS, PENDING_BLOCKS, placeInContent, renderOldPreview, syncHighlights, syncDeletedBlocks } from "./agent-native-diff";
import { BATCH_ID, BEFORE_AGENT, NEW_BLOCK, acceptAgentBlock, isDeletedBlock, revertAgentBlock } from "./agent-snapshot";
import { diffText } from "./agent-text-diff";
import type { registerPendingDock } from "./pending";

const uriFor = (block: Element, attrs?: Record<string, string>) => {
    const uri = (attrs ? attrs["custom-agent-uri"] : block.getAttribute("custom-agent-uri"))?.trim() ?? "";
    return /^[a-z][a-z0-9+.-]*:/i.test(uri) && !/^(javascript|data|vbscript):/i.test(uri) ? uri : "";
};

export function openAgentUri(uri: string, openOpenUiUri: (uri: string) => boolean) {
    if (/^openui:\/\//i.test(uri)) { openOpenUiUri(uri); return; }
    const host = window as Window & { require?: (name: string) => { shell: { openExternal(uri: string): Promise<void> } } };
    if (host.require) {
        void host.require("electron").shell.openExternal(uri).catch(reason => showMessage(String(reason), 5000, "error"));
    } else window.open(uri, "_blank", "noopener,noreferrer");
}

export function registerAgentBlocks(plugin: Plugin, openOpenUiUri: (uri: string) => boolean, pending: ReturnType<typeof registerPendingDock>) {
    let active = true;
    const editors = new Map<HTMLElement, { refresh: () => void; clearTitle: (ids: string[]) => void; dispose: () => void }>();
    const editorHighlights = new Map<HTMLElement, Range[]>();

    let hideCurrent: (() => void) | undefined;
    const mount = (protyle: IProtyle) => {
        const editor = protyle.wysiwyg?.element;
        if (!editor) return;
        const mounted = editors.get(editor);
        if (mounted) {
            mounted.refresh();
            return;
        }
        const content = editor.closest<HTMLElement>(".protyle-content");
        if (!content) return;
        const doc = editor.ownerDocument;
        const controls = doc.createElement("div");
        controls.className = "ontology-agent-controls";
        const preview = doc.createElement("div");
        preview.className = "ontology-agent-old-preview";
        preview.setAttribute("contenteditable", "false");
        preview.setAttribute("role", "note");
        preview.setAttribute("aria-label", "Previous text before agent edit");
        const actions = doc.createElement("div");
        actions.className = "ontology-agent-actions";
        const icons = createRoot(actions);
        icons.render([
            createElement(ListChecks, { key: "batch", className: "ontology-agent-batch", size: 16, role: "button", tabIndex: 0, "aria-label": "Review Pending batch" }, createElement("title", null, "Review Pending batch")),
            createElement(Check, { key: "accept", className: "ontology-agent-accept", size: 16, role: "button", tabIndex: 0, "aria-label": "Accept changes" }, createElement("title", null, "Accept changes")),
            createElement(Undo2, { key: "revert", className: "ontology-agent-revert", size: 16, role: "button", tabIndex: 0, "aria-label": "Revert changes" }, createElement("title", null, "Revert changes")),
            createElement(Link, { key: "source", className: "ontology-agent-source", size: 16, role: "button", tabIndex: 0, "aria-label": "Open agent source" }, createElement("title", null, "Open agent source")),
        ]);
        controls.hidden = actions.hidden = true;
        content.append(controls, actions);

        let alive = true, frame = 0, busy = false, signature = "";
        let point: { x: number; y: number } | undefined, target: HTMLElement | undefined;

        let inline: ReturnType<typeof pending.inline> | undefined;
        let titleAttrs: Record<string, string> = {};
        const idFor = (block: HTMLElement) => block === protyle.title?.element ? protyle.block.rootID : block.dataset.nodeId;
        const beforeFor = (block: HTMLElement) => block === protyle.title?.element ? titleAttrs[BEFORE_AGENT] : block.getAttribute(BEFORE_AGENT);
        const batchFor = (block: HTMLElement) => block === protyle.title?.element ? titleAttrs[BATCH_ID] : block.getAttribute(BATCH_ID);
        const sourceFor = (block: HTMLElement) => uriFor(block, block === protyle.title?.element ? titleAttrs : undefined);
        const loadTitle = async () => {
            const id = protyle.block.rootID;
            if (!id || !protyle.title) return;
            try {
                const response = await fetchSyncPost("/api/attr/getBlockAttrs", { id });
                if (alive && active && protyle.block.rootID === id && response.code === 0) { titleAttrs = response.data ?? {}; refresh(); }
            } catch (reason) { if (alive && active) showMessage(String(reason), 5000, "error"); }
        };

        const find = (node: Node | null): HTMLElement | undefined => {
            const element = node instanceof Element ? node : node?.parentElement;
            const title = protyle.title?.element;
            if (element && title?.contains(element)) return batchFor(title) || beforeFor(title) || sourceFor(title) ? title : undefined;
            const owned = element?.closest<HTMLElement>(`[data-node-id][${BATCH_ID}]:not([${BATCH_ID}=""]):not(.protyle-wysiwyg__embed *)`);
            if (owned?.closest(".protyle-wysiwyg") === editor) return owned;
            let block = element?.closest<HTMLElement>(PENDING_BLOCKS);
            let ancestor = block;
            while (ancestor?.closest(".protyle-wysiwyg") === editor) {
                if (!ancestor.querySelector(MODIFIED_BLOCKS)) block = ancestor;
                ancestor = ancestor.parentElement?.closest<HTMLElement>(PENDING_BLOCKS);
            }
            block ??= element?.closest<HTMLElement>('[data-node-id][custom-agent-uri]:not([custom-agent-uri=""]):not(.protyle-wysiwyg__embed *)');
            return block?.closest(".protyle-wysiwyg") === editor && (block.getAttribute(BEFORE_AGENT) || uriFor(block)) ? block : undefined;
        };

        const hide = () => { controls.hidden = actions.hidden = true; preview.remove(); };
        const render = () => {
            cancelAnimationFrame(frame);
            frame = 0;
            if (!alive) return;
            const viewport = content.getBoundingClientRect();
            syncDeletedBlocks(editor);
            if (titleAttrs.id !== protyle.block.rootID) titleAttrs = {};
            editorHighlights.set(editor, highlightChanges(editor, protyle.title?.element, titleAttrs[BEFORE_AGENT]));
            syncHighlights(editorHighlights);

            const underPointer = point ? doc.elementFromPoint(point.x, point.y) : null;
            const retained = target && find(target === protyle.title?.element ? target : editor.querySelector(`[data-node-id="${target.dataset.nodeId}"]`));
            const inside = (element: Node | null) => !!element && (controls.contains(element) || actions.contains(element));
            const selection = doc.getSelection();
            const selecting = selection && !selection.isCollapsed && preview.contains(selection.anchorNode);
            const hovered = inside(underPointer) || selecting ? retained : find(underPointer);
            const focused = inside(doc.activeElement) ? retained
                : content.contains(doc.activeElement) ? find(doc.getSelection()?.focusNode ?? doc.activeElement) : undefined;
            target = hovered || focused || undefined;
            if (!target) { hide(); return; }
            const rect = target.getBoundingClientRect();
            if (rect.bottom <= viewport.top || rect.top >= viewport.bottom || !rect.width || !rect.height) { hide(); return; }
            if (hideCurrent !== hide) hideCurrent?.();
            hideCurrent = hide;
            actions.hidden = false;
            const before = beforeFor(target) ?? "";
            const uri = sourceFor(target);
            const batch = batchFor(target);
            const id = idFor(target);
            if (inline?.id !== id) inline = batch && id ? pending.inline(batch, id) : undefined;
            actions.toggleAttribute("data-batch", !!batch);
            actions.toggleAttribute("data-pending", !!batch || !!before);
            actions.toggleAttribute("data-source", !batch && !!uri);
            actions.title = batch ? "Review Pending batch" : uri;
            const modified = !!before && before !== NEW_BLOCK && !isDeletedBlock(target);
            controls.hidden = !modified;
            if (!modified) preview.remove();
            else {
                const live = collectEditableText(target).text;
                const next = `${before}\0${live}`;
                if (signature !== next) { renderOldPreview(doc, preview, before, diffText(before, live).removed); signature = next; }
                preview.dataset.blockId = idFor(target);
                if (preview.parentElement !== controls) controls.prepend(preview);
            }
            controls.style.width = `${rect.width}px`;
            const badges = target.querySelector(":scope > .protyle-attr") ?? target.closest('[data-type="NodeListItem"]')?.querySelector(":scope > .protyle-attr");
            const badgeRect = badges?.getBoundingClientRect();
            const badge = badgeRect?.width && badgeRect.height ? badgeRect : undefined;
            const actionHeight = actions.offsetHeight || 16;
            placeInContent(content, actions, (badge ? badge.left - 4 : rect.right), rect.top - actionHeight);
            if (modified) {
                const height = controls.offsetHeight;
                const top = Math.min(rect.top - actionHeight, badge?.top ?? rect.top);
                placeInContent(content, controls, rect.left, rect.bottom + height <= viewport.bottom ? rect.bottom : top - height);
            }
        };

        const refresh = () => { if (alive && !frame) frame = requestAnimationFrame(render); };
        const move = (event: PointerEvent) => { point = { x: event.clientX, y: event.clientY }; refresh(); };
        const leave = () => { point = undefined; refresh(); };
        const preserveSelection = (event: Event) => { event.preventDefault(); event.stopPropagation(); };

        const reflect = (ids: string[], value: string) => {
            for (const view of editors.values()) view.clearTitle(ids);
            for (const id of ids) {
                for (const root of editors.keys()) {
                    for (const block of root.querySelectorAll(`[data-node-id="${id}"]`)) block.setAttribute(BEFORE_AGENT, value);
                }
            }
            refresh();
        };

        const pendingAncestorsToClear = (block: HTMLElement) => {
            const ids: string[] = [];
            for (let parent = block.parentElement?.closest<HTMLElement>(PENDING_BLOCKS);
                parent?.closest(".protyle-wysiwyg") === editor;
                parent = parent.parentElement?.closest<HTMLElement>(PENDING_BLOCKS)) {
                const other = [...parent.querySelectorAll<HTMLElement>(PENDING_BLOCKS)].some(
                    child => !block.contains(child) && !child.contains(block) && !ids.includes(child.dataset.nodeId!),
                );
                if (!other) ids.push(parent.dataset.nodeId!);
            }
            return ids;
        };

        const onAction = async (event: MouseEvent | KeyboardEvent) => {
            if ("key" in event && event.key !== "Enter" && event.key !== " ") return;
            const icon = (event.target as Element).closest(".ontology-agent-batch, .ontology-agent-accept, .ontology-agent-revert, .ontology-agent-source");
            if (!icon || !target || !active) return;
            preserveSelection(event);
            const batch = batchFor(target);
            if (icon.classList.contains("ontology-agent-batch")) { if (batch) pending.open(batch); return; }
            if (icon.classList.contains("ontology-agent-source")) { const uri = sourceFor(target); if (uri) openAgentUri(uri, openOpenUiUri); return; }
            const id = idFor(target);
            if (!id || busy || (!batch && !beforeFor(target))) return;
            busy = true;
            try {
                const accept = icon.classList.contains("ontology-agent-accept");
                if (batch || inline) {
                    if (!inline || inline.batch !== batch || inline.id !== id) throw new Error("Selection changed. Review the remaining items.");
                    await inline.apply(accept ? "accept" : "reject");
                    if (alive && active) void loadTitle();
                    return;
                }
                const extra = pendingAncestorsToClear(target);
                const cleared = [id, ...extra];
                if (accept) {
                    for (const child of target.querySelectorAll<HTMLElement>(PENDING_BLOCKS)) if (child.dataset.nodeId) cleared.push(child.dataset.nodeId);
                    await acceptAgentBlock(id, cleared.filter(blockId => blockId !== id));
                } else await revertAgentBlock(id, extra, target === protyle.title?.element ? protyle.title : undefined);
                if (alive && active) reflect(cleared, "");
            } catch (reason) { if (alive) showMessage(String(reason), 5000, "error"); }
            finally { inline = undefined; busy = false; refresh(); }
        };
        const observer = new MutationObserver(refresh);
        observer.observe(editor, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [BATCH_ID, BEFORE_AGENT, "custom-agent-uri"] });
        if (protyle.title) observer.observe(protyle.title.element, { subtree: true, childList: true, characterData: true });
        content.addEventListener("pointermove", move);
        content.addEventListener("pointerover", move);
        content.addEventListener("pointerleave", leave);
        content.addEventListener("scroll", refresh);
        content.addEventListener("focusin", refresh);
        content.addEventListener("focusout", refresh);
        doc.addEventListener("selectionchange", refresh);
        actions.addEventListener("mousedown", preserveSelection);
        actions.addEventListener("click", onAction);
        actions.addEventListener("keydown", onAction);
        editors.set(editor, {
            refresh() { void loadTitle(); refresh(); },
            clearTitle(ids) { if (ids.includes(protyle.block.rootID!)) { titleAttrs[BEFORE_AGENT] = ""; refresh(); } },
            dispose() {
                alive = false;
                cancelAnimationFrame(frame);
                observer.disconnect();
                syncDeletedBlocks(editor, false);
                content.removeEventListener("pointermove", move);
                content.removeEventListener("pointerover", move);
                content.removeEventListener("pointerleave", leave);
                content.removeEventListener("scroll", refresh);
                content.removeEventListener("focusin", refresh);
                content.removeEventListener("focusout", refresh);
                doc.removeEventListener("selectionchange", refresh);
                actions.removeEventListener("mousedown", preserveSelection);
                actions.removeEventListener("click", onAction);
                actions.removeEventListener("keydown", onAction);
                icons.unmount();
                editorHighlights.delete(editor);
                syncHighlights(editorHighlights);
                if (hideCurrent === hide) hideCurrent = undefined;
                controls.remove();
                actions.remove();
                target = undefined;
            },
        });
        void loadTitle();
        refresh();
    };

    const loaded = ({ detail }: CustomEvent<IEventBusMap["loaded-protyle-static"]>) => {
        for (const [editor, view] of editors) if (!editor.isConnected) { view.dispose(); editors.delete(editor); }
        mount(detail.protyle);
    };
    const destroyed = ({ detail }: CustomEvent<IEventBusMap["destroy-protyle"]>) => {
        const editor = detail.protyle.wysiwyg?.element;
        if (!editor) return;
        editors.get(editor)?.dispose();
        editors.delete(editor);
    };
    const menu = ({ detail }: CustomEvent<IEventBusMap["click-blockicon"]>) => {
        if (detail.blockElements.length !== 1) return;
        const batch = detail.blockElements[0].getAttribute(BATCH_ID);
        if (batch) {
            detail.menu.addItem({ icon: "iconCheck", label: "Review Pending batch", click() { if (active) pending.open(batch); } });
            return;
        }
        const uri = uriFor(detail.blockElements[0]);
        if (uri) detail.menu.addItem({ icon: "iconLink", label: "Open agent source", click() { if (active) openAgentUri(uri, openOpenUiUri); } });
    };
    const events = ["loaded-protyle-static", "loaded-protyle-dynamic", "switch-protyle"] as const;
    for (const event of events) plugin.eventBus.on(event, loaded);
    plugin.eventBus.on("destroy-protyle", destroyed);
    plugin.eventBus.on("click-blockicon", menu);
    for (const model of getAllModels().editor) {
        mount(model.editor.protyle);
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
