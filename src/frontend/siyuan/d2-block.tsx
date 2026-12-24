import type { D2 } from "@d2lang/d2";
import d2Url from "@d2lang/d2?url&no-inline";
import { Eye, FileCode, SquareArrowOutUpRight } from "lucide-react";
import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { getAllModels, type IProtyle, type Plugin } from "siyuan";
import type { OpenUIHost } from "../../frontend_core/fcomponent/runtime-host";
import { D2Diagram } from "../../frontend_core/fcomponent/d2-diagram";
import { IconButton } from "../../frontend_core/fcomponent/icon-button";
import { canInteract } from "./openui-block";
import "./d2-block.scss";

export function createD2Renderer(signal: AbortSignal) {
    let ready: Promise<{ renderer: D2; failed: boolean }> | undefined;
    async function startWorker() {
        const { D2 } = await import(d2Url) as typeof import("@d2lang/d2");
        signal.throwIfAborted();
        const renderer = new D2();
        const dispose = () => {
            signal.removeEventListener("abort", dispose);
            return renderer.dispose();
        };
        signal.addEventListener("abort", dispose);
        try {
            await renderer.version();
        } catch (error) {
            await dispose();
            throw error;
        }

        signal.throwIfAborted();
        const state = { renderer, failed: false };
        const fail = () => {
            if (state.failed) return;
            state.failed = true;
            ready = undefined;
            void dispose();
        };
        const { worker } = renderer as D2 & { worker: Worker };
        const { onerror, onmessage } = worker;
        worker.onerror = event => {
            onerror?.call(worker, event);
            fail();
        };
        worker.onmessage = event => {
            onmessage?.call(worker, event);
            if (event.data.type === "error" && event.data.id === undefined) fail();
        };
        return state;
    }

    async function render(source: string, retry: boolean): Promise<string> {
        signal.throwIfAborted();
        ready ??= startWorker().catch(startWorker).catch(error => {
            ready = undefined;
            throw error;
        });
        const state = await ready;
        try {
            return await state.renderer.renderSVG(source, { pad: 20 });
        } catch (error) {
            if (!state.failed || !retry) throw error;
            return render(source, false);
        }
    }
    return (source: string) => render(source, true);
}

type Navigation = { host: OpenUIHost; openInTab: (id: string) => void };

function InlineDiagram({ source, editing, interactive, nodeId, host, openInTab }: Navigation & {
    source: string; editing: boolean; interactive: boolean; nodeId?: string;
}) {
    const [showSource, setShowSource] = useState(editing);
    return <>
        <div className="ontology-d2-actions">
            <IconButton label={showSource ? "Hide source" : "Show source"} aria-pressed={showSource}
                onClick={() => setShowSource(!showSource)}>{showSource ? <Eye /> : <FileCode />}</IconButton>
            {nodeId && <IconButton label="Open in tab" disabled={!interactive}
                onClick={() => openInTab(nodeId)}><SquareArrowOutUpRight /></IconButton>}
        </div>
        <D2Diagram source={source} interactive={interactive} host={host} />
    </>;
}

function watchBlocks(protyle: IProtyle, editor: HTMLElement, navigation: Navigation) {
    const views = new Map<Element, { root: Root; mount: HTMLElement; source?: string; interactive?: boolean; nodeId?: string }>();
    const refresh = () => {
        const interactive = canInteract(editor);
        const current = new Set<Element>();
        let first = true;
        for (const block of editor.querySelectorAll('[data-type="NodeCodeBlock"], [data-type="NodeCustomBlock"][data-info="ontology/openui"]')) {
            if (block.closest(".protyle-wysiwyg") !== editor) continue;
            if (block.matches('[data-type="NodeCustomBlock"]')) { first = false; continue; }
            const toolbar = block.querySelector(":scope > .protyle-action");
            if (toolbar?.querySelector(".protyle-action__language")?.textContent !== "d2") continue;
            const code = block.querySelector(":scope > .hljs > [contenteditable]");
            if (!code) continue;
            current.add(toolbar);
            const nodeId = first ? protyle.block.rootID : undefined;
            first = false;
            let view = views.get(toolbar);
            if (!view || view.mount.parentElement !== toolbar) {
                view?.root.unmount();
                toolbar.querySelector(".ontology-d2-inline")?.remove();
                const mount = editor.ownerDocument.createElement("div");
                mount.className = "ontology-root ontology-d2-inline";
                mount.contentEditable = "false";
                toolbar.append(mount);
                view = { mount, root: createRoot(mount) };
                views.set(toolbar, view);
            }
            const source = code.textContent;
            if (source === view.source && interactive === view.interactive && nodeId === view.nodeId) continue;
            Object.assign(view, { source, interactive, nodeId });
            view.root.render(<InlineDiagram {...navigation} source={source} nodeId={nodeId}
                editing={code.contains(editor.ownerDocument.getSelection()?.focusNode ?? null)} interactive={interactive} />);
        }
        for (const [toolbar, view] of views) if (!current.has(toolbar)) {
            view.root.unmount();
            view.mount.remove();
            views.delete(toolbar);
        }
    };
    let timer: ReturnType<typeof setTimeout>;
    const observer = new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 120);
    });
    observer.observe(editor, { childList: true, characterData: true, subtree: true, attributeFilter: ["data-readonly", "contenteditable"] });
    refresh();
    return () => {
        observer.disconnect();
        clearTimeout(timer);
        for (const { root, mount } of views.values()) { root.unmount(); mount.remove(); }
    };
}

export function registerD2Blocks(plugin: Plugin, navigation: Navigation) {
    const editors = new Map<HTMLElement, () => void>();
    const load = (protyle: IProtyle) => {
        const editor = protyle.wysiwyg?.element;
        if (editor && !editors.has(editor)) editors.set(editor, watchBlocks(protyle, editor, navigation));
    };
    const loaded = ({ detail }: CustomEvent<{ protyle: IProtyle }>) => load(detail.protyle);
    const destroy = ({ detail }: CustomEvent<{ protyle: IProtyle }>) => {
        const editor = detail.protyle.wysiwyg?.element;
        if (editor) { editors.get(editor)?.(); editors.delete(editor); }
    };
    const events = ["loaded-protyle-static", "loaded-protyle-dynamic", "switch-protyle"] as const;
    for (const event of events) plugin.eventBus.on(event, loaded);
    plugin.eventBus.on("destroy-protyle", destroy);
    if (typeof getAllModels === "function") {
        for (const model of getAllModels().editor) load(model.editor.protyle);
    }
    return () => {
        for (const event of events) plugin.eventBus.off(event, loaded);
        plugin.eventBus.off("destroy-protyle", destroy);
        for (const dispose of editors.values()) dispose();
        editors.clear();
    };
}
