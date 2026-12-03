import { createRoot, type Root } from "react-dom/client";
import { openTab, type Plugin } from "siyuan";
import { Canvas } from "../frontend/canvas";

import { canvasStore } from "./file-api";

const TAB_TYPE = "okf_canvas";
const DEFAULT_PATH = "/data/storage/okf-brain.canvas";

/** One native SiYuan tab registration. Each restored tab owns its React root. */
export function registerCanvasTab(plugin: Plugin) {
    const roots = new Map<Element, Root>();
    plugin.addTab({
        type: TAB_TYPE,
        init() {
            const container = this.element.ownerDocument.createElement("div");
            container.className = "okf-root okf-canvas-tab";
            this.element.append(container);
            const root = createRoot(container);
            roots.set(this.element, root);
            const data = (this.data as Record<string, unknown> | undefined) ?? {};
            this.data = data;
            root.render(<Canvas store={canvasStore} initialPath={typeof data.path === "string" ? data.path : DEFAULT_PATH}
                onPathChange={path => { data.path = path; }}
                openBlock={id => { void openTab({ app: plugin.app, doc: { id } }); }} />);
        },
        destroy() {
            roots.get(this.element)?.unmount();
            roots.delete(this.element);
            this.element.replaceChildren();
        },
    });
    const open = () => openTab({
        app: plugin.app,
        custom: { id: plugin.name + TAB_TYPE, icon: "iconGraph", title: "OKF Canvas", data: { path: DEFAULT_PATH } },
    });
    plugin.addTopBar({ icon: "iconGraph", title: "Open OKF Canvas", position: "right", callback: open });
    return { open, dispose: () => { roots.forEach(root => root.unmount()); roots.clear(); } };
}
