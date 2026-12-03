import { createRoot, type Root } from "react-dom/client";
import { openTab, showMessage, type Plugin } from "siyuan";
import { Canvas } from "../../front/fgeneral/canvas";

import { createCanvasLinks } from "./canvas-links";
import { canvasStore } from "./file-api";

const TAB_TYPE = "okf_canvas";
const DEFAULT_PATH = "/data/storage/okf-brain.canvas";

export function registerCanvasTab(plugin: Plugin) {
    let active = true;
    const roots = new Map<Element, Root>();
    const links = createCanvasLinks(id => {
        if (!active) return;
        void openTab({ app: plugin.app, doc: { id } })
            .catch(() => { if (active) showMessage("Could not open document.", 5000, "error"); });
    });
    const destroy = (element: Element) => {
        roots.get(element)?.unmount();
        roots.delete(element);
        element.replaceChildren();
    };
    plugin.addTab({
        type: TAB_TYPE,
        init() {
            if (!active) return;
            if (roots.has(this.element)) destroy(this.element);
            const container = this.element.ownerDocument.createElement("div");
            container.className = "okf-root okf-canvas-tab";
            this.element.append(container);
            const root = createRoot(container);
            roots.set(this.element, root);
            const data = (this.data as Record<string, unknown> | undefined) ?? {};
            this.data = data;
            root.render(<Canvas store={canvasStore} links={links} initialPath={typeof data.path === "string" ? data.path : DEFAULT_PATH}
                onPathChange={path => { data.path = path; }} />);
        },
        destroy() {
            destroy(this.element);
        },
    });
    const open = async () => {
        if (!active) return;
        try { await openTab({ app: plugin.app,
            custom: { id: plugin.name + TAB_TYPE, icon: "iconGraph", title: "OKF Canvas", data: { path: DEFAULT_PATH } },
        }); }
        catch { if (active) showMessage("Could not open canvas.", 5000, "error"); }
    };
    const topBar = plugin.addTopBar({ icon: "iconGraph", title: "Open OKF Canvas", position: "right", callback: () => { void open(); } });
    return { open, dispose() {
        active = false;
        topBar.remove();
        for (const element of roots.keys()) destroy(element);
    } };
}
