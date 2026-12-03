import { createRoot, type Root } from "react-dom/client";
import { openTab, showMessage, type Plugin, type Tab } from "siyuan";
import type { VaultGraphPort } from "../../contracts/vault-graph";
import { CardTab } from "../../front/fgeneral/card-tab";
import { WebPortal } from "./web-portal";

const TAB_TYPE = "okf_card";

export function registerCardTab(plugin: Plugin, graph: VaultGraphPort) {
    let active = true;
    const views = new Map<Element, { nodeId: string; tab: Tab; root: Root; container: HTMLElement }>();
    const pending = new Set<string>();
    const find = (nodeId: string) => [...views.values()].find(view => view.nodeId === nodeId);
    const focus = (tab: Tab) => tab.parent.switchTab(tab.headElement);
    const destroy = (element: Element) => {
        const view = views.get(element);
        if (!view) return;
        views.delete(element);
        view.root.unmount();
        view.container.remove();
    };

    plugin.addTab({
        type: TAB_TYPE,
        init() {
            const data: unknown = this.data;
            if (!active || !data || typeof data !== "object" || !("nodeId" in data) ||
                typeof data.nodeId !== "string" || !data.nodeId) {
                this.tab.close();
                return;
            }
            destroy(this.element);
            const existing = find(data.nodeId);
            if (existing) {
                this.tab.close();
                focus(existing.tab);
                return;
            }
            const container = this.element.ownerDocument.createElement("div");
            container.className = "okf-root okf-card-tab";
            this.element.append(container);
            const root = createRoot(container);
            views.set(this.element, { nodeId: data.nodeId, tab: this.tab, root, container });
            this.data = { nodeId: data.nodeId };
            root.render(<CardTab nodeId={data.nodeId} graph={graph} WebPortal={WebPortal} />);
        },
        destroy() {
            destroy(this.element);
        },
    });

    return {
        openInTab(nodeId: string): void {
            if (!active) return;
            const existing = find(nodeId);
            if (existing) { focus(existing.tab); return; }
            if (pending.has(nodeId)) return;
            pending.add(nodeId);
            void openTab({
                app: plugin.app,
                custom: { id: plugin.name + TAB_TYPE, icon: "iconFile", title: "OKF Card", data: { nodeId } },
                openNewTab: true,
            }).catch(() => {
                if (active) showMessage("Could not open card tab.", 5000, "error");
            }).finally(() => pending.delete(nodeId));
        },
        dispose() {
            active = false;
            pending.clear();
            for (const element of views.keys()) destroy(element);
        },
    };
}
