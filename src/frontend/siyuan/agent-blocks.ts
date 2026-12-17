import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Check, Link, Undo2 } from "lucide-react";
import * as siyuan from "siyuan";
import type { IEventBusMap, IProtyle, Plugin } from "siyuan";

import { clearDeletionHint, collectEditableText, highlightChanges, MODIFIED_BLOCKS, PENDING_BLOCKS, placeInContent, renderOldPreview, syncHighlights } from "./agent-native-diff";
import { BATCH_ID, BEFORE_AGENT, NEW_BLOCK, acceptAgentBlock, revertAgentBlock } from "./agent-snapshot";
import { diffText } from "./agent-text-diff";
import type { registerPendingDock } from "./pending";

const { fetchSyncPost, getAllModels, getFrontend, showMessage } = siyuan;
const linkLabel = (batch: string | null) => batch ? "Review Pending diff" : "Open agent source";
const actionIcon = (Icon: typeof Link, key: string, label: string) => createElement(Icon, {
    key, className: `ontology-agent-${key}`, size: 16, role: "button", tabIndex: 0, "aria-label": label,
}, createElement("title", null, label));

const uriFor = (block: Element, attrs?: Record<string, string>) => {
    const uri = (attrs ? attrs["custom-agent-uri"] : block.getAttribute("custom-agent-uri"))?.trim() ?? "";
    return /^[a-z][a-z0-9+.-]*:/i.test(uri) && !/^(javascript|data|vbscript):/i.test(uri) ? uri : "";
};

export function openAgentUri(uri: string, openInternalUri: (uri: string) => boolean) {
    if (/^(openui|siyuan):\/\//i.test(uri) && openInternalUri(uri)) return;
    const host = window as Window & { require?: (name: string) => { shell: { openExternal(uri: string): Promise<void> } } };
    if (host.require) {
        void host.require("electron").shell.openExternal(uri).catch(reason => showMessage(String(reason), 5000, "error"));
    } else window.open(uri, "_blank", "noopener,noreferrer");
}

export function registerAgentBlocks(plugin: Plugin, openOpenUiUri: (uri: string) => boolean, pending: ReturnType<typeof registerPendingDock>) {
    const mobileWeb = getFrontend() === "browser-mobile";
    let active = true;
    const editors = new Map<HTMLElement, { refresh: () => void; clearTitle: (ids: string[]) => void; dispose: () => void }>();
    const editorHighlights = new Map<HTMLElement, Range[]>();

    const openLink = (batch: string | null, id: string | undefined, uri: string) => {
        if (!active) return;
        if (batch) pending.open(batch, id);
        else if (uri) openAgentUri(uri, openOpenUiUri);
    };
    let hideCurrent: (() => void) | undefined;
    const mount = (protyle: IProtyle) => {
        const editor = protyle.wysiwyg?.element;
        if (!editor) return;
        const mounted = editors.get(editor);
        if (mounted) return mounted.refresh();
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
        const acceptIcon = actionIcon(Check, "accept", "Accept changes");
        const revertIcon = actionIcon(Undo2, "revert", "Revert changes");
        controls.hidden = actions.hidden = true;
        content.append(controls, actions);

        let alive = true, frame = 0, busy = false, signature = "", label = "";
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
                : mobileWeb ? find(selection?.focusNode ?? null)
                : content.contains(doc.activeElement) ? find(selection?.focusNode ?? doc.activeElement) : undefined;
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
            if (label !== linkLabel(batch)) {
                label = linkLabel(batch);
                icons.render([acceptIcon, revertIcon, actionIcon(Link, "source", label)]);
            }
            actions.toggleAttribute("data-pending", !!batch || !!before);
            actions.toggleAttribute("data-source", !!batch || !!uri);
            actions.title = batch ? label : uri;
            const modified = !!before && before !== NEW_BLOCK;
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
            const icon = (event.target as Element).closest(".ontology-agent-accept, .ontology-agent-revert, .ontology-agent-source");
            if (!icon || !target || !active) return;
            preserveSelection(event);
            const batch = batchFor(target);
            const id = idFor(target);
            if (icon.classList.contains("ontology-agent-source")) return openLink(batch, id, sourceFor(target));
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
        const listeners = new AbortController();
        const options = { signal: listeners.signal };
        content.addEventListener("pointermove", move, options);
        content.addEventListener("pointerover", move, options);
        content.addEventListener("pointerleave", leave, options);
        content.addEventListener("click", event => {
            if ((event.target as Element).hasAttribute("data-ontology-deleted-label")) { preserveSelection(event); editor.blur(); }
        }, { ...options, capture: true });
        for (const event of ["scroll", "focusin", "focusout"]) content.addEventListener(event, refresh, options);
        doc.addEventListener("selectionchange", refresh, options);
        actions.addEventListener("mousedown", preserveSelection, options);
        actions.addEventListener("click", onAction, options);
        actions.addEventListener("keydown", onAction, options);
        editors.set(editor, {
            refresh() { void loadTitle(); refresh(); },
            clearTitle(ids) { if (ids.includes(protyle.block.rootID!)) { titleAttrs[BEFORE_AGENT] = ""; refresh(); } },
            dispose() {
                alive = false;
                cancelAnimationFrame(frame);
                observer.disconnect();
                editor.querySelectorAll<HTMLElement>("[data-ontology-deleted-label]").forEach(clearDeletionHint);
                listeners.abort();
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
        const [block] = detail.blockElements;
        const batch = block.getAttribute(BATCH_ID), uri = uriFor(block);
        if (batch || uri) detail.menu.addItem({
            icon: "iconLink", label: linkLabel(batch), click: () => openLink(batch, block.dataset.nodeId, uri),
        });
    };
    const events = ["loaded-protyle-static", "loaded-protyle-dynamic", "switch-protyle"] as const;
    for (const event of events) plugin.eventBus.on(event, loaded);
    plugin.eventBus.on("destroy-protyle", destroyed);
    plugin.eventBus.on("click-blockicon", menu);
    if (typeof getAllModels === "function") {
        for (const model of getAllModels().editor) mount(model.editor.protyle);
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
