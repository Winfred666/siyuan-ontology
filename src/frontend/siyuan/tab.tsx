import { pluginBackend } from "./backend";
import { DocumentIconRenderer } from "../../frontend_core/fcomponent/document-icon";
import { NativeDocumentIcon } from "./document-icon";
import { DocumentLinkDrag } from "../../frontend_core/fcomponent/document-link-drag";
import { dragDocumentLinks } from "./document-links";
import { createRoot, type Root } from "react-dom/client";
import { getActiveTab, getAllModels, openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";
import type { OpenUIHost } from "../../frontend_core/fcomponent/runtime-host";
import { createLoader, Loader } from "../../frontend_core/fcomponent/loader";

import { createVaultGraph } from "./vault-graph";
import { registerCardTab } from "./card-tab";
import { createDocumentEditor } from "./document-editor";
import { resolveNodeIdFromText } from "./resolve-node-id";
import { revealDocument } from "./document-navigation";
import { registerCanvasDock } from "./canvas-dock";
import { createDocumentContextMenu } from "./document-context-menu";

import { registerCanvasCopyCommand } from "./canvas-commands";
import { createDocumentFocus } from "./document-focus";

const TAB_TYPE = "ontology_canvas";
const GRAPH_ID = "graph_base";
const canvas = createLoader(() => import("../../frontend_core/fgeneral/canvas"));

export function registerCanvasTab(plugin: Plugin, runtime: Omit<OpenUIHost, "openLink">) {
    const backend = pluginBackend(plugin);
    let active = true;
    const roots = new Map<Element, { root: Root; observer: MutationObserver; resize: ResizeObserver }>();
    const menus = new WeakMap<Root, ReturnType<typeof createDocumentContextMenu>>();
    const selections = new WeakMap<HTMLElement, readonly string[]>();
    const DocumentEditor = createDocumentEditor(plugin.app);
    const graph = createVaultGraph(plugin, id => cards.openInTab(id), () => active);
    const current = typeof getAllModels === "function" && typeof getActiveTab === "function"
        ? getAllModels().editor.find(model => model.parent === getActiveTab())
        : undefined;
    const focus = createDocumentFocus(current?.editor.protyle.block.rootID);
    const cards = registerCardTab(plugin, graph, runtime, DocumentEditor, focus.activate);
    const { host, openLink, openInTab } = cards;
    const revealNode = (id: string) => {
        void revealDocument(backend, id, () => active).catch(() => {
            if (active) showMessage("Could not reveal document in the file explorer.", 5000, "error");
        });
    };
    const activated = ({ detail }: CustomEvent<IEventBusMap["switch-protyle"]>) => {
        if (detail.protyle.element.closest(".ontology-native-document-editor")) return;
        const id = detail.protyle.block.rootID;
        if (active && id && detail.protyle.element.checkVisibility({ visibilityProperty: true })) focus.activate(id);
    };
    plugin.eventBus.on("switch-protyle", activated);
    plugin.eventBus.on("loaded-protyle-static", activated);
    const renderCanvas = (root: Root, visible: boolean, container: HTMLElement) => {
        const menuActive = () => active && container.isConnected && container.checkVisibility({ visibilityProperty: true }) &&
            container.clientWidth > 0 && container.clientHeight > 0;
        const documentMenu = menus.get(root) ?? createDocumentContextMenu(backend, menuActive);
        menus.set(root, documentMenu);
        const openDocumentMenu = (ids: readonly string[], position: { x: number; y: number }) => {
            void documentMenu(ids, position).catch(reason => {
                if (menuActive()) showMessage(reason instanceof Error ? reason.message : String(reason), 5000, "error");
            });
        };
        root.render(<Loader name="Canvas" resource={canvas}>{({ Canvas }) =>
            <DocumentIconRenderer value={NativeDocumentIcon}><DocumentLinkDrag value={dragDocumentLinks}><Canvas host={host} graph={graph} DocumentEditor={DocumentEditor}
                onSelectionChange={ids => selections.set(container, ids)} subscribeFocus={focus.subscribe} revealNode={revealNode} visible={visible} openDocumentMenu={openDocumentMenu}
                resolveNodeIdFromText={text => resolveNodeIdFromText(backend, text)} /></DocumentLinkDrag></DocumentIconRenderer>
        }</Loader>);
    };
    registerCanvasCopyCommand(plugin, () => {
        const target = document.activeElement;
        const container = target?.closest<HTMLElement>(".ontology-canvas-tab");
        if (!active || !container?.checkVisibility({ visibilityProperty: true }) || !container.clientWidth || !container.clientHeight ||
            target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [data-canvas-editor]') ||
            document.getSelection()?.isCollapsed === false) return [];
        return selections.get(container) ?? [];
    }, graph.copyNodeUri, reason => showMessage(reason instanceof Error ? reason.message : String(reason), 5000, "error"));
    const dock = registerCanvasDock(plugin, renderCanvas);
    const destroy = (element: Element) => {
        const mounted = roots.get(element);
        mounted?.observer.disconnect();
        mounted?.resize.disconnect();
        mounted?.root.unmount();
        roots.delete(element);
        element.replaceChildren();
    };
    plugin.addTab({
        type: TAB_TYPE,
        init() {
            if (!active) return;
            if (roots.size && !roots.has(this.element)) { this.tab.close(); return; }
            if (roots.has(this.element)) destroy(this.element);
            const container = this.element.ownerDocument.createElement("div");
            container.className = "ontology-root ontology-canvas-tab";
            this.element.append(container);
            const root = createRoot(container);
            const render = () => renderCanvas(root, this.tab.headElement.classList.contains("item--focus") &&
                container.checkVisibility({ visibilityProperty: true }) && !!container.clientWidth && !!container.clientHeight, container);
            const observer = new MutationObserver(render);
            observer.observe(this.tab.headElement, { attributes: true, attributeFilter: ["class"] });
            const resize = new ResizeObserver(render);
            resize.observe(container);
            roots.set(this.element, { root, observer, resize });
            this.data = { id: GRAPH_ID };
            render();
        },
        destroy() {
            destroy(this.element);
        },
    });
    const open = async () => {
        if (!active) return;
        try { await openTab({ app: plugin.app,
            custom: { id: plugin.name + TAB_TYPE, icon: "iconGraph", title: "Ontology Canvas", data: { id: GRAPH_ID } },
        }); }
        catch { if (active) showMessage("Could not open canvas.", 5000, "error"); }
    };
    const topBar = plugin.addTopBar({ icon: "iconGraph", title: "Open Ontology Canvas", position: "right", callback: () => { void open(); } });
    return { open, host, openLink, openInTab, dispose() {
        active = false;
        plugin.eventBus.off("switch-protyle", activated);
        plugin.eventBus.off("loaded-protyle-static", activated);
        focus.dispose();
        dock.dispose();
        cards.dispose();
        topBar.remove();
        for (const element of roots.keys()) destroy(element);
    } };
}
