import type { HostProps, OpenUIHost } from "../../frontend_core/fcomponent/runtime-host";
import type { VaultGraphPort } from "../../frontend_core/fgeneral/canvas";
import { DocumentIconRenderer } from "../../frontend_core/fcomponent/document-icon";
import { NativeDocumentIcon } from "./document-icon";
import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Dialog, Menu, getAllTabs, getFrontend, openMobileFileById, openTab, showMessage, type Custom, type Plugin } from "siyuan";
import type { VaultNode } from "../../contracts/vault-graph";
import { Prefab, canOpenCardView, type PrefabProps } from "../../frontend_core/fcomponent/prefab-registry";
import type { ActionEvent } from "@openuidev/react-lang";
import { parseLink, parseOpenUiUri, type OpenUiUri } from "../../frontend_core/fgeneral/openui-uri";
import { OpenUIPrefab } from "../../frontend_core/fcomponent/openui-prefab";
import { observeDocumentTab } from "./document-focus";
import { openExternal } from "./desktop";
import { canInteract } from "./openui-block";

const TAB_TYPE = "ontology_card";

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
                if (!node || !canOpenCardView(node)) close();
                else setNode(node);
            } catch { if (active && latest === request) close(); }
        };
        const unsubscribe = graph.subscribe(() => { void check(); });
        void check();
        return () => { active = false; unsubscribe(); };
    }, [nodeId, graph, close]);
    return node ? <div className="ontology-card-view"><Prefab host={host} node={node} mode="tab" actions={graph}
        DocumentEditor={DocumentEditor} interactive /></div> : null;
}

type Target = OpenUiUri | { nodeId: string; prefabName?: string };
type View = { model: Custom; root: Root; container: HTMLElement; disposeFocus?: () => void };
type Entry = { target: Target; title: string; order: number; view?: View };

const tabKey = (target: Target) => "nodeId" in target ? target.prefabName ?? target.nodeId : target.prefabName;

export function registerCardTab(plugin: Plugin, graph: VaultGraphPort, runtime: Omit<OpenUIHost, "openLink">, DocumentEditor: PrefabProps["DocumentEditor"], activateDocument: (id: string) => void) {
    const openLink = (href: string) => follow(parseLink(href));
    const host = Object.freeze({ ...runtime, onAction, openLink });
    const type = plugin.name + TAB_TYPE;
    const parsePrefab = async (link: ReturnType<typeof parseLink>) => {
        const { library } = await host.openUI.get();
        return parseOpenUiUri(link, Object.values(library.components));
    };
    const frontend = getFrontend();
    const mobile = frontend === "browser-mobile" || frontend === "mobile";
    let viewer: { dialog: Dialog; root: Root } | undefined;
    let active = true;
    let order = 0;
    const views = new Map<string, Entry>();
    const error = (reason: unknown) => { if (active) showMessage(reason instanceof Error ? reason.message : String(reason), 5000, "error"); };

    function content(target: Target, order: number, close: () => void) {
        return "nodeId" in target
            ? <DocumentIconRenderer value={NativeDocumentIcon}><NativeCardTab key={target.nodeId} host={host} nodeId={target.nodeId}
                graph={graph} DocumentEditor={DocumentEditor} close={close} /></DocumentIconRenderer>
            : <OpenUIPrefab key={order} host={host} {...target} onAction={onAction}
                onError={errors => errors.forEach(item => error(item.message))} />;
    }

    function openMobile(target: Target, title: string, requested: number) {
        if (!viewer) {
            const back = () => dialog.destroy();
            const dialog = new Dialog({
                width: "100vw", height: "100dvh", hideCloseIcon: true,
                content: '<div class="ontology-root ontology-card-tab"></div>',
                destroyCallback() {
                    window.removeEventListener("popstate", back);
                    if (history.state?.ontologyCard === requested) history.back();
                    root.unmount();
                    viewer = undefined;
                },
            });
            const root = createRoot(dialog.element.querySelector(".ontology-card-tab")!);
            viewer = { dialog, root };
            if (frontend === "browser-mobile") {
                history.pushState({ ontologyCard: requested }, "");
                window.addEventListener("popstate", back);
            }
        }
        const { dialog, root } = viewer;
        const close = () => dialog.destroy();
        root.render(<>
            <div className="block__icons">
                <button type="button" className="b3-button b3-button--text" onClick={close}>Back</button>
                <span className="fn__ellipsis">{title}</span>
            </div>
            {content(target, requested, close)}
        </>);
    }

    function render({ target, title, order, view }: Entry) {
        if (!view) return;
        const { model, root, container } = view;
        const { tab } = model;
        model.data = target;
        if (tab.title !== title) tab.updateTitle(title);
        view.disposeFocus?.();
        view.disposeFocus = "nodeId" in target ? observeDocumentTab(tab, () => activateDocument(target.nodeId)) : undefined;
        root.render(content(target, order, () => tab.close()));
        if (order) container.focus({ preventScroll: true });
    }

    function destroy(model: Custom) {
        for (const [key, { view }] of views) {
            if (view?.model !== model) continue;
            views.delete(key);
            view.disposeFocus?.();
            view.root.unmount();
            view.container.remove();
            break;
        }
    }

    if (!mobile) plugin.addTab({
        type: TAB_TYPE,
        async init() {
            if (!active) { this.tab.close(); return; }
            try {
                const data: unknown = this.data;
                if (!data || typeof data !== "object") throw new Error("Invalid OpenUI tab.");
                const { uri, nodeId, prefabName } = data as Partial<OpenUiUri & { nodeId: string }>;
                const target = typeof uri === "string" ? await parsePrefab(parseLink(uri))
                    : typeof nodeId === "string" && nodeId ? { nodeId, prefabName } : null;
                if (!active || !this.element.isConnected) return;
                if (!target) throw new Error("Invalid OpenUI tab.");
                destroy(this);
                const key = tabKey(target);
                const entry = views.get(key) ?? { target, title: this.tab.title, order: 0 };
                if (entry.view) { this.tab.close(); return; }
                const container = this.element.ownerDocument.createElement("div");
                container.className = "ontology-root ontology-card-tab";
                container.tabIndex = -1;
                this.element.append(container);
                entry.view = { model: this, root: createRoot(container), container };
                views.set(key, entry);
                render(entry);
            } catch (reason) { error(reason); this.tab.close(); }
        },
        destroy() { destroy(this); },
    });

    function open(target: Target, title: string, requested = ++order) {
        if (mobile) return openMobile(target, title, requested);
        const key = tabKey(target);
        const existing = views.get(key);
        if (existing) {
            if (requested < existing.order) return;
            Object.assign(existing, { target, title, order: requested });
            const tab = existing.view?.model.tab;
            if (tab) tab.parent.switchTab(tab.headElement);
            render(existing);
            return;
        }
        const entry = { target, title, order: requested };
        const restored = getAllTabs(type).find(tab => {
            const saved = tab.headElement.dataset.initdata;
            if (!saved) return false;
            const { customModelData } = JSON.parse(saved) as { customModelData?: Target };
            return customModelData && tabKey(customModelData) === key;
        });
        views.set(key, entry);
        if (restored) { restored.parent.switchTab(restored.headElement); return; }
        void openTab({ app: plugin.app, openNewTab: true,
            custom: { id: type, icon: "iconFile", title, data: target },
        }).catch(reason => {
            if (views.get(key) === entry) views.delete(key);
            error(reason);
        });
    }

    function follow(link: ReturnType<typeof parseLink>, title?: string) {
        if (!active || !link || link.kind === "blocked") return;
        const { href, url } = link;
        try {
            if (url.protocol === "siyuan:") {
                const note = /^siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})(?:[/?#]|$)/i.exec(href);
                if (!note) return;
                if (mobile) {
                    viewer?.dialog.destroy();
                    openMobileFileById(plugin.app, note[1], ["cb-get-context", "cb-get-focus"]);
                } else void openTab({ app: plugin.app, doc: { id: note[1], action: ["cb-get-context", "cb-get-focus"] } }).catch(error);
            } else if (link.kind === "openui") {
                const requested = ++order;
                void parsePrefab(link).then(binding => {
                    if (active && binding) open(binding, title || binding.prefabName, requested);
                }).catch(error);
            } else if (navigator.userActivation?.isActive !== false) {
                void openExternal(href).catch(() => {
                    if (!active) return;
                    const menu = new Menu();
                    menu.addItem({ label: "Could not open link", type: "readonly" });
                    menu.addItem({ label: "Copy Link", icon: "iconCopy", click: () => navigator.clipboard.writeText(href).catch(error) });
                    menu.open({ x: innerWidth / 2, y: innerHeight / 2 });
                });
            }
        } catch (reason) { error(reason); }
    }

    function onAction(event: ActionEvent) {
        if (event.type === "open_url" && typeof event.params?.url === "string") openLink(event.params.url);
    }

    const click = (event: MouseEvent) => {
        if (event.defaultPrevented || !(event.target instanceof Element)) return;
        const anchor = event.target.closest('[data-type~="a"][data-href], a[href]');
        if (!anchor) return;
        const link = parseLink(anchor.getAttribute("data-href") ?? anchor.getAttribute("href") ?? "");
        if (!link || link.kind === "web" || (link.kind !== "blocked" && link.url.protocol === "siyuan:")) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.button === 0 && !event.ctrlKey && !event.shiftKey && !event.altKey && canInteract(anchor.closest(".protyle-wysiwyg"))) {
            follow(link, anchor.textContent ?? undefined);
        }
    };
    document.addEventListener("click", click, true);

    return {
        host, openLink,
        openInTab(nodeId: string): void {
            if (!active) return;
            const requested = ++order;
            void graph.readGraph().then(async ({ nodes }) => {
                if (!active) return;
                const node = nodes.find(node => node.id === nodeId);
                if (!node) throw new Error("Node is no longer available.");
                if (!canOpenCardView(node)) {
                    if (node.hasDocument !== false) {
                        if (mobile) openMobileFileById(plugin.app, nodeId);
                        else graph.openNode(nodeId);
                    }
                    return;
                }
                const prefabName = node.prefab && (await host.openUI.get()).prefabName(node.prefab.source);
                if (active) open({ nodeId, prefabName }, node.label, requested);
            }).catch(error);
        },
        dispose() {
            active = false;
            document.removeEventListener("click", click, true);
            viewer?.dialog.destroy();
            for (const { view } of views.values()) if (view) destroy(view.model);
            views.clear();
        },
    };
}
