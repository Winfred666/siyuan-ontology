import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Check, Link, Undo2 } from "lucide-react";
import * as siyuan from "siyuan";
import type { IEventBusMap, IProtyle, Plugin } from "siyuan";

import { clearDeletionHint, collectEditableText, highlightChanges, placeInContent, renderOldPreview, syncHighlights } from "./agent-native-diff";
import { BATCH_ID, BEFORE_AGENT, NEW_BLOCK, REVIEW_ATTRIBUTES } from "./agent-snapshot";
import { diffText } from "./agent-text-diff";
import { parseLink } from "../../frontend_core/fgeneral/openui-uri";
import { decideVisible, type inlineItems } from "./pending-review";

interface Pending {
    inline: ReturnType<typeof inlineItems>;
    open(batch: string, id?: string): void;
    refresh(): void;
    schedule(): void;
}

const markers = REVIEW_ATTRIBUTES.map(key => `[${key}]`).join(",");
const candidates = `[data-node-id]:is(${markers}):not(.protyle-wysiwyg__embed *),[data-ontology-pending],[data-ontology-deleted-label]`;

const linkLabel = (batch?: string) => batch ? "Review Pending diff" : "Open agent source";
function actionIcon(Icon: typeof Link, key: string, label: string, id: string, item: string) {
    const props = {
        key: key + id, "data-block": id, "data-item": item, className: `ontology-agent-${key}`,
        size: 16, role: "button", tabIndex: 0, "aria-label": label,
    };
    return createElement(Icon, props, createElement("title", null, label));
}

const uriFor = (block: Element, attrs?: Record<string, string>) => {
    const link = parseLink((attrs ? attrs["custom-agent-uri"] : block.getAttribute("custom-agent-uri")) ?? "");
    return link && link.kind !== "blocked" ? link.href : "";
};

export function registerAgentBlocks(plugin: Plugin, openLink: (uri: string) => void, pending: Pending) {
    const { fetchSyncPost, getAllModels, getFrontend, showMessage } = siyuan;
    const mobileWeb = getFrontend() === "browser-mobile";
    let active = true;
    const editors = new Map<HTMLElement, { refresh: () => void; sync: () => void; dispose: () => void }>();
    const editorHighlights = new Map<HTMLElement, Range[]>();

    const openSource = (batch: string | undefined, id: string | undefined, uri: string) => {
        if (!active) return;
        if (batch) pending.open(batch, id);
        else if (uri) openLink(uri);
    };
    const decideBlock = async (id: string, decision: "accept" | "reject", batch?: string) => {
        if (!active) return;
        try {
            await decideVisible(plugin, id, decision, batch);
        } catch (reason) {
            if (active) showMessage(String(reason), 5000, "error");
        } finally {
            pending.refresh();
        }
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
        controls.hidden = actions.hidden = true;
        content.append(controls, actions);

        let alive = true, frame = 0, busy = false, signature = "", rendered: string | undefined;
        let point: { x: number; y: number } | undefined, target: HTMLElement | undefined;

        let titleAttrs: Record<string, string> = {};
        const idFor = (block: HTMLElement) => block === protyle.title?.element ? protyle.block.rootID : block.dataset.nodeId;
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
            if (element && title?.contains(element)) return sourceFor(title) ? title : undefined;
            const block = element?.closest<HTMLElement>('[data-ontology-pending]:not([data-ontology-pending=""]),[data-node-id][custom-agent-uri]:not([custom-agent-uri=""]):not(.protyle-wysiwyg__embed *)');
            return block?.closest(".protyle-wysiwyg") === editor ? block : undefined;
        };

        const hide = () => {
            if (!actions.hidden) icons.render(null);
            rendered = undefined;
            controls.hidden = actions.hidden = true;
            preview.remove();
        };
        const render = () => {
            cancelAnimationFrame(frame);
            frame = 0;
            if (!alive) return;
            const viewport = content.getBoundingClientRect();
            if (titleAttrs.id !== protyle.block.rootID) titleAttrs = {};
            const titleBefore = pending.inline.has(protyle.block.rootID!) ? titleAttrs[BEFORE_AGENT] : undefined;
            editorHighlights.set(editor, highlightChanges(editor, protyle.title?.element, titleBefore));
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
            const id = idFor(target);
            if (!id) { hide(); return; }
            const inline = pending.inline.get(id);
            const uri = sourceFor(target);
            if (!inline && !uri) { hide(); return; }
            actions.hidden = false;
            const before = inline && target.getAttribute(BEFORE_AGENT);
            const item = inline?.item.item_id ?? "";
            const label = linkLabel(inline?.batch);
            if (rendered !== (item || id)) {
                rendered = item || id;
                icons.render([
                    inline && actionIcon(Check, "accept", "Accept changes", id, item),
                    inline && actionIcon(Undo2, "revert", "Revert changes", id, item),
                    actionIcon(Link, "source", label, id, item),
                ]);
            }
            actions.title = inline ? label : uri;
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

        const onAction = async (event: MouseEvent | KeyboardEvent) => {
            if ("key" in event && event.key !== "Enter" && event.key !== " ") return;
            const icon = (event.target as Element).closest(".ontology-agent-accept, .ontology-agent-revert, .ontology-agent-source");
            if (!icon || !target || !active) return;
            preserveSelection(event);
            const id = idFor(target);
            if (!id || busy || icon.getAttribute("data-block") !== id) return;
            const inline = pending.inline.get(id);
            if (icon.classList.contains("ontology-agent-source")) return openSource(inline?.batch, id, sourceFor(target));
            busy = true;
            await decideBlock(id, icon.classList.contains("ontology-agent-accept") ? "accept" : "reject", inline?.batch);
            busy = false;
        };
        const observer = new MutationObserver(records => {
            refresh();
            if (records.some(record => record.type === "attributes" || [...record.addedNodes].some(node =>
                node instanceof Element && (node.matches(candidates) || node.querySelector(candidates))))) pending.schedule();
        });
        observer.observe(editor, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...REVIEW_ATTRIBUTES, "custom-agent-uri"] });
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
            refresh() {
                void loadTitle();
                if (editor.querySelector(candidates)) queueMicrotask(pending.schedule);
                refresh();
            },
            sync() {
                for (const block of editor.querySelectorAll<HTMLElement>(candidates)) {
                    block.dataset.ontologyPending = pending.inline.get(block.dataset.nodeId!)?.item.target.action ?? "";
                }
                refresh();
            },
            dispose() {
                alive = false;
                cancelAnimationFrame(frame);
                observer.disconnect();
                editor.querySelectorAll<HTMLElement>("[data-ontology-deleted-label]").forEach(clearDeletionHint);
                editor.querySelectorAll("[data-ontology-pending]").forEach(block => block.removeAttribute("data-ontology-pending"));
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
        editors.get(editor)!.refresh();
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
        const id = block.dataset.nodeId;
        if (!id) return;
        const batch = pending.inline.get(id)?.batch, uri = uriFor(block);
        if (!batch && block.dataset.ontologyPending === "" && REVIEW_ATTRIBUTES.some(key => block.getAttribute(key))) {
            const owner = block.getAttribute(BATCH_ID) || undefined;
            detail.menu.addItem({ icon: "iconCheck", label: "Accept changes", click: () => void decideBlock(id, "accept", owner) });
        }
        if (batch || uri) detail.menu.addItem({
            icon: "iconLink", label: linkLabel(batch), click: () => openSource(batch, id, uri),
        });
    };
    const events = ["loaded-protyle-static", "loaded-protyle-dynamic", "switch-protyle"] as const;
    for (const event of events) plugin.eventBus.on(event, loaded);
    plugin.eventBus.on("destroy-protyle", destroyed);
    plugin.eventBus.on("click-blockicon", menu);
    const current = globalThis.window?.siyuan?.mobile?.editor?.protyle;
    if (current) mount(current);
    if (typeof getAllModels === "function") {
        for (const model of getAllModels().editor) mount(model.editor.protyle);
    }
    return {
        needed: () => [...editors.keys()].some(editor => editor.querySelector(candidates)),
        sync: () => { for (const view of editors.values()) view.sync(); },
        dispose() {
            active = false;
            for (const event of events) plugin.eventBus.off(event, loaded);
            plugin.eventBus.off("destroy-protyle", destroyed);
            plugin.eventBus.off("click-blockicon", menu);
            for (const view of editors.values()) view.dispose();
            editors.clear();
            editorHighlights.clear();
            syncHighlights(editorHighlights);
        },
    };
}
