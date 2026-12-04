import { createRoot, type Root } from "react-dom/client";
import { openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { Canvas, type CanvasProps } from "../../front/fgeneral/canvas";

import { createVaultGraph } from "./vault-graph";
import { WebPortal } from "./web-portal";
import { registerCardTab } from "./card-tab";
import { usePrefabs, type PrefabSettings } from "./settings";
import { createDocumentEditor } from "./document-editor";
import { resolveNodeIdFromText } from "./resolve-node-id";
import { revealDocument } from "./document-navigation";

const TAB_TYPE = "okf_canvas";
const GRAPH_ID = "graph_base";

function NativeCanvas({ settings, ...props }: CanvasProps & { settings: PrefabSettings }) {
    const prefabs = usePrefabs(settings);
    return <Canvas {...props} prefabs={prefabs} />;
}

export function registerCanvasTab(plugin: Plugin, settings: PrefabSettings, host: HostCapabilities) {
    let active = true;
    const roots = new Map<Element, { root: Root; observer: MutationObserver }>();
    const DocumentEditor = createDocumentEditor(plugin.app);
    const graph = createVaultGraph(plugin, id => cards.openInTab(id), () => active);
    const cards = registerCardTab(plugin, graph, settings, host, DocumentEditor);
    const revealNode = (id: string) => {
        void revealDocument(id, () => active).catch(() => {
            if (active) showMessage("Could not reveal document in the file explorer.", 5000, "error");
        });
    };
    const subscribeFocus = (listener: (id: string) => void) => {
        const activated = ({ detail }: CustomEvent<IEventBusMap["switch-protyle"]>) => {
            if (detail.protyle.element.closest(".okf-native-document-editor")) return;
            // TODO: Expose the extracted document ID through the future shared focus contract.
            const id = detail.protyle.block.rootID;
            if (active && id && detail.protyle.element.checkVisibility({ visibilityProperty: true })) listener(id);
        };
        plugin.eventBus.on("switch-protyle", activated);
        plugin.eventBus.on("loaded-protyle-static", activated);
        return () => {
            plugin.eventBus.off("switch-protyle", activated);
            plugin.eventBus.off("loaded-protyle-static", activated);
        };
    };
    const destroy = (element: Element) => {
        const mounted = roots.get(element);
        mounted?.observer.disconnect();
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
            container.className = "okf-root okf-canvas-tab";
            this.element.append(container);
            const root = createRoot(container);
            const render = () => root.render(<NativeCanvas host={host} settings={settings} graph={graph} WebPortal={WebPortal} DocumentEditor={DocumentEditor}
                subscribeFocus={subscribeFocus} revealNode={revealNode}
                visible={this.tab.headElement.classList.contains("item--focus")}
                resolveNodeIdFromText={resolveNodeIdFromText} />);
            const observer = new MutationObserver(render);
            observer.observe(this.tab.headElement, { attributes: true, attributeFilter: ["class"] });
            roots.set(this.element, { root, observer });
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
            custom: { id: plugin.name + TAB_TYPE, icon: "iconGraph", title: "OKF Canvas", data: { id: GRAPH_ID } },
        }); }
        catch { if (active) showMessage("Could not open canvas.", 5000, "error"); }
    };
    const topBar = plugin.addTopBar({ icon: "iconGraph", title: "Open OKF Canvas", position: "right", callback: () => { void open(); } });
    const dock = plugin.addDock({
        config: { position: "LeftTop", size: { width: 240, height: 0 }, icon: "iconGraph", title: "OKF Canvas" },
        type: TAB_TYPE, data: {},
        init() {
            this.element.innerHTML = '<button class="b3-button" type="button">Open OKF Canvas</button>';
            this.element.querySelector("button")?.addEventListener("click", () => { void open(); });
        },
    });
    return { open, dispose() {
        active = false;
        cards.dispose();
        topBar.remove();
        plugin.removeDock(dock.id);
        for (const element of roots.keys()) destroy(element);
    } };
}
