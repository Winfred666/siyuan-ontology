import { fetchSyncPost, openTab, type IEventBusMap, type Plugin } from "siyuan";
import { openAgentUri } from "./agent-blocks";

export type PendingItem = { kind: "agent-edit"; title: string; uri: string; sourceUri?: string };

export async function collectPending(): Promise<PendingItem[]> {
    const result = await fetchSyncPost("/api/query/sql", {
        stmt: "SELECT b.id, b.content, b.updated, a.value AS source_uri, (SELECT content FROM blocks WHERE id = b.root_id) AS document_title FROM blocks b JOIN attributes p ON p.block_id = b.id AND p.name = 'custom-ontology-before-agent' AND p.value != '' LEFT JOIN attributes a ON a.block_id = b.id AND a.name = 'custom-agent-uri' ORDER BY b.updated DESC LIMIT -1",
    });
    if (result.code !== 0) throw new Error(result.msg || "Could not load Pending.");
    if (result.truncated) throw new Error(`Pending is incomplete: SiYuan limited the result to ${result.limit} rows.`);
    const rows = (result.data ?? []) as { id: string; content: string; document_title: string | null; source_uri: string | null }[];
    return rows.map(row => {
        const source = row.source_uri?.trim();
        const sourceUri = source && /^[a-z][a-z0-9+.-]*:/i.test(source) && !/^(javascript|data|vbscript):/i.test(source) ? source : undefined;
        return { kind: "agent-edit", title: `Diff ${row.document_title?.trim() || row.id} · ${row.content.trim() || row.id}`, uri: `siyuan://blocks/${row.id}`, ...(sourceUri ? { sourceUri } : {}) };
    });
}

export function registerPendingDock(plugin: Plugin, openOpenUiUri: (uri: string) => boolean) {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const views = new Map<Element, { refresh: () => void; dispose: () => void }>();
    const destroy = (element: Element) => { views.get(element)?.dispose(); views.delete(element); };
    const schedule = () => {
        if (!active || !views.size) return;
        clearTimeout(timer);
        timer = setTimeout(() => { timer = undefined; for (const view of views.values()) void view.refresh(); }, 200);
    };
    const changed = ({ detail }: CustomEvent<IEventBusMap["ws-main"]>) => {
        if (detail.cmd === "databaseIndexCommit" || detail.cmd === "transactions") schedule();
    };
    plugin.eventBus.on("ws-main", changed);
    plugin.eventBus.on("sync-end", schedule);
    plugin.addDock({
        type: "ontology_pending",
        config: { position: "RightBottom", size: { width: 320, height: 0 }, icon: "iconCheck", title: "Pending", show: true },
        data: {},
        init() {
            if (!active) return;
            destroy(this.element);
            const element = this.element, doc = element.ownerDocument;
            const wrapper = doc.createElement("div");
            wrapper.className = "fn__flex-1 fn__flex-column";
            wrapper.style.height = "100%";
            wrapper.innerHTML = `<div class="block__icons">
                <div class="block__logo"><svg class="block__logoicon"><use href="#iconCheck"></use></svg>Pending</div>
                <span class="fn__flex-1 fn__space"></span>
                <button type="button" class="block__icon ariaLabel" aria-label="Refresh Pending"><svg><use href="#iconRefresh"></use></svg></button>
                <span data-type="min" class="block__icon ariaLabel" aria-label="Hide Pending"><svg><use href="#iconMin"></use></svg></span>
            </div>`;
            const refreshButton = wrapper.querySelector<HTMLButtonElement>("button")!;
            const list = doc.createElement("ul");
            list.className = "b3-list fn__flex-1";
            list.setAttribute("aria-label", "Pending decisions");
            wrapper.append(list);
            element.append(wrapper);
            let alive = true, busy = false, requested = 0, previous = "";
            const message = (text: string) => {
                const row = doc.createElement("li");
                row.className = "b3-list-item b3-list-item--hide-action";
                row.textContent = text;
                list.replaceChildren(row);
            };
            const render = (items: PendingItem[]) => {
                list.replaceChildren();
                if (!items.length) { message("No pending decisions"); return; }
                for (const item of items) {
                    const row = doc.createElement("li");
                    row.className = "b3-list-item";
                    const target = doc.createElement("button");
                    target.type = "button";
                    target.className = "b3-list-item__text b3-button b3-button--text";
                    target.textContent = item.title;
                    target.title = item.uri;
                    target.onclick = () => {
                        if (alive && active) openTab({ app: plugin.app, doc: { id: item.uri.slice("siyuan://blocks/".length), action: ["cb-get-hl", "cb-get-focus"] } });
                    };
                    row.append(target);
                    if (item.sourceUri) {
                        const source = doc.createElement("button");
                        source.type = "button";
                        source.className = "b3-list-item__meta b3-button b3-button--text";
                        source.textContent = "Source";
                        source.title = item.sourceUri;
                        source.setAttribute("aria-label", `Open source: ${item.sourceUri}`);
                        source.onclick = () => { if (alive && active) openAgentUri(item.sourceUri!, openOpenUiUri); };
                        row.append(source);
                    }
                    list.append(row);
                }
            };
            const refresh = async () => {
                if (!alive) return;
                const request = ++requested;
                if (busy) return;
                busy = true;
                refreshButton.disabled = true;
                try {
                    const items = await collectPending();
                    if (!alive || request !== requested) return;
                    const next = JSON.stringify(items);
                    if (next !== previous) { render(items); previous = next; }
                } catch (reason) {
                    if (alive && request === requested) { previous = ""; message(String(reason)); }
                } finally {
                    busy = false;
                    refreshButton.disabled = false;
                    if (alive && request !== requested) void refresh();
                }
            };
            message("Loading Pending…");
            refreshButton.onclick = refresh;
            views.set(element, { refresh, dispose() {
                alive = false;
                refreshButton.onclick = null;
                element.replaceChildren();
            } });
            void refresh();
        },
        destroy() { destroy(this.element); },
    });
    return () => {
        if (!active) return;
        active = false;
        clearTimeout(timer);
        plugin.eventBus.off("ws-main", changed);
        plugin.eventBus.off("sync-end", schedule);
        for (const element of views.keys()) destroy(element);
    };
}
