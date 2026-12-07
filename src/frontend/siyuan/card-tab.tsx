import type { HostProps } from "../../frontend_core/fcomponent/runtime-host";
import type { VaultGraphPort } from "../../frontend_core/fgeneral/canvas";
import { DocumentIconRenderer } from "../../frontend_core/fcomponent/document-icon";
import { NativeDocumentIcon } from "./document-icon";
import { DocumentLinkDrag } from "../../frontend_core/fcomponent/document-link-drag";
import { dragNodeUris } from "./document-drag";
import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { openTab, showMessage, type Plugin, type Tab } from "siyuan";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import type { VaultNode } from "../../contracts/vault-graph";
import { WebPortal } from "./web-portal";
import { Prefab, canOpenPrefabView, type PrefabProps } from "../../frontend_core/fcomponent/prefab-registry";

import { observeDocumentTab } from "./document-focus";

const TAB_TYPE = "okf_card";

function NativeCardTab({ nodeId, graph, close, host, DocumentEditor }: HostProps & {
    nodeId: string; graph: VaultGraphPort; close: () => void; DocumentEditor: PrefabProps["DocumentEditor"];
}) {
    const [node, setNode] = useState<VaultNode>();
    useEffect(() => {
        let active = true;
        let request = 0;
        const check = async () => {
            const latest = ++request;
            try {
                const node = (await graph.readGraph()).nodes.find(node => node.id === nodeId);
                if (!active || latest !== request) return;
                if (!node || !canOpenPrefabView(node)) close();
                else setNode(node);
            } catch { if (active && latest === request) close(); }
        };
        const unsubscribe = graph.subscribe(() => { void check(); });
        void check();
        return () => { active = false; unsubscribe(); };
    }, [nodeId, graph, close]);
    return node ? <div className="okf-card-view"><Prefab host={host} node={node} mode="tab" actions={graph}
        WebPortal={WebPortal} DocumentEditor={DocumentEditor} interactive /></div> : null;
}

export function registerCardTab(plugin: Plugin, graph: VaultGraphPort, host: HostCapabilities, DocumentEditor: PrefabProps["DocumentEditor"], activateDocument: (id: string) => void) {
    let active = true;
    const views = new Map<Element, { nodeId: string; tab: Tab; root: Root; container: HTMLElement; disposeFocus: () => void }>();
    const pending = new Set<string>();
    const find = (nodeId: string) => [...views.values()].find(view => view.nodeId === nodeId);
    const focus = (tab: Tab) => tab.parent.switchTab(tab.headElement);
    const destroy = (element: Element) => {
        const view = views.get(element);
        if (!view) return;
        views.delete(element);
        view.disposeFocus();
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
            const nodeId = data.nodeId;
            const disposeFocus = observeDocumentTab(this.tab, () => { if (active) activateDocument(nodeId); });
            views.set(this.element, { nodeId, tab: this.tab, root, container, disposeFocus });
            this.data = { nodeId: data.nodeId };
            root.render(<DocumentIconRenderer value={NativeDocumentIcon}><DocumentLinkDrag value={dragNodeUris}><NativeCardTab host={host} nodeId={data.nodeId} graph={graph} DocumentEditor={DocumentEditor} close={() => this.tab.close()} /></DocumentLinkDrag></DocumentIconRenderer>);
        },
        destroy() {
            destroy(this.element);
        },
    });

    return {
        openInTab(nodeId: string): void {
            if (!active) return;
            if (pending.has(nodeId)) return;
            pending.add(nodeId);
            void (async () => {
                const node = (await graph.readGraph()).nodes.find(node => node.id === nodeId);
                if (!active) return;
                if (!node) throw new Error("Node is no longer available.");
                if (!canOpenPrefabView(node)) {
                    if (node.hasDocument !== false) graph.openNode(nodeId);
                    return;
                }
                const existing = find(nodeId);
                if (existing) { focus(existing.tab); return; }
                await openTab({ app: plugin.app,
                    custom: { id: plugin.name + TAB_TYPE, icon: "iconFile", title: node.label, data: { nodeId } },
                    openNewTab: true,
                });
            })().catch(() => {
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
