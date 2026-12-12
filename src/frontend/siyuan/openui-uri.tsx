import { createRoot, type Root } from "react-dom/client";
import { openTab, showMessage, type Plugin, type Tab } from "siyuan";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { parseOpenUiUri } from "../../frontend_core/fgeneral/openui-uri";
import { OpenUIPrefab } from "../../frontend_core/fcomponent/openui-prefab";
import { getPrefabLibraries } from "../../frontend_core/fcomponent/prefab-library";

const TAB_TYPE = "ontology_openui_uri";

export function registerOpenUiUriTabs(plugin: Plugin, host: HostCapabilities) {
    let active = true;
    const parseUri = (href: string) => parseOpenUiUri(href, Object.values(getPrefabLibraries().library.components));
    const views = new Map<Element, { uri: string; tab: Tab; root: Root; container: HTMLElement }>();
    const pending = new Set<string>();
    const error = (reason: unknown) => { if (active) showMessage(reason instanceof Error ? reason.message : String(reason), 5000, "error"); };
    const find = (uri: string) => [...views.values()].find(view => view.uri === uri);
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
            if (!active) { this.tab.close(); return; }
            try {
                const data: unknown = this.data;
                if (!data || typeof data !== "object" || !("uri" in data) || typeof data.uri !== "string") throw new Error("Invalid OpenUI tab.");
                const binding = parseUri(data.uri);
                if (!binding) throw new Error("Invalid OpenUI URI.");
                destroy(this.element);
                const existing = find(binding.uri);
                if (existing) { this.tab.close(); focus(existing.tab); return; }
                const container = this.element.ownerDocument.createElement("div");
                container.className = "ontology-root ontology-card-tab";
                this.element.append(container);
                const root = createRoot(container);
                views.set(this.element, { uri: binding.uri, tab: this.tab, root, container });
                this.data = binding;
                root.render(<OpenUIPrefab {...binding} host={host}
                    onError={errors => errors.forEach(item => error(item.message))} />);
            } catch (reason) { error(reason); this.tab.close(); }
        },
        destroy() { destroy(this.element); },
    });

    function openOpenUiUri(href: string, { title }: { title?: string } = {}): boolean {
        if (!active) return false;
        try {
            const binding = parseUri(href);
            if (!binding) return false;
            const existing = find(binding.uri);
            if (existing) { focus(existing.tab); return true; }
            if (pending.has(binding.uri)) return true;
            pending.add(binding.uri);
            void openTab({ app: plugin.app, openNewTab: true,
                custom: { id: plugin.name + TAB_TYPE, icon: "iconFile", title: title || binding.prefabName, data: binding },
            }).catch(error).finally(() => pending.delete(binding.uri));
        } catch (reason) { error(reason); }
        return true;
    }

    function openPrefabLink(href: string) {
        const note = /^siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})(?:[/?#]|$)/i.exec(href);
        if (!note) return openOpenUiUri(href);
        void openTab({ app: plugin.app, doc: { id: note[1], action: ["cb-get-hl", "cb-get-focus"] } }).catch(error);
        return true;
    }

    const click = (event: MouseEvent) => {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.shiftKey || event.altKey) return;
        const diagram = event.target instanceof Element && event.target.hasAttribute("data-openui-diagram");
        const target = diagram ? event.composedPath()[0] : event.target;
        const link = target instanceof Element ? target.closest('[data-type~="a"][data-href], a[href]') : null;
        const href = link?.getAttribute("data-href") ?? link?.getAttribute("href");
        const open = diagram ? openPrefabLink : openOpenUiUri;
        if (!href || !open(href, { title: link?.textContent ?? undefined })) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    };
    document.addEventListener("click", click, true);
    return { openOpenUiUri, openPrefabLink, dispose() {
        active = false;
        document.removeEventListener("click", click, true);
        pending.clear();
        for (const element of views.keys()) destroy(element);
    } };
}
