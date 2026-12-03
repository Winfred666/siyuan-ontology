import { createRoot, type Root } from "react-dom/client";
import { openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";
import { Canvas, type CanvasProps } from "../../front/fgeneral/canvas";

import { createVaultGraph } from "./vault-graph";
import { WebPortal } from "./web-portal";
import { registerCardTab } from "./card-tab";
import { usePrefabBindings, type PrefabSettings } from "./settings";

const TAB_TYPE = "okf_canvas";
const GRAPH_ID = "graph_base";

function NativeCanvas({ settings, ...props }: CanvasProps & { settings: PrefabSettings }) {
    const prefabBindings = usePrefabBindings(settings);
    return <Canvas {...props} prefabBindings={prefabBindings} />;
}

export function registerCanvasTab(plugin: Plugin, settings: PrefabSettings) {
    let active = true;
    const roots = new Map<Element, Root>();
    const graph = createVaultGraph(plugin, id => cards.openInTab(id), () => active);
    const cards = registerCardTab(plugin, graph, settings);
    const subscribeFocus = (listener: (id: string) => void) => {
        const activated = ({ detail }: CustomEvent<IEventBusMap["switch-protyle"]>) => {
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
        roots.get(element)?.unmount();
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
            roots.set(this.element, root);
            this.data = { id: GRAPH_ID };
            root.render(<NativeCanvas settings={settings} graph={graph} WebPortal={WebPortal} subscribeFocus={subscribeFocus} />);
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
    return { open, dispose() {
        active = false;
        cards.dispose();
        topBar.remove();
        for (const element of roots.keys()) destroy(element);
    } };
}
