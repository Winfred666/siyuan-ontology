import { fetchSyncPost, openTab, type IEventBusMap, type Plugin } from "siyuan";

import { BEFORE_AGENT, deletedLabel, NEW_BLOCK } from "./agent-snapshot";

export type PendingItem = { tag_title: "Diff"; timestamp: string; kind: "agent-edit"; title: string; uri: string };

export async function queryPending<T>(columns: string): Promise<T[]> {
    const result = await fetchSyncPost("/api/query/sql", {
        stmt: `SELECT ${columns} FROM blocks b JOIN attributes a ON a.block_id = b.id
            WHERE a.name = '${BEFORE_AGENT}' AND a.value != '' ORDER BY b.updated ASC, b.id ASC LIMIT -1`,
    });
    if (result.code !== 0) throw new Error(result.msg || "Could not load Pending.");
    if (result.truncated) throw new Error(`Pending is incomplete: SiYuan limited the result to ${result.limit} rows.`);
    return (result.data ?? []) as T[];
}

export async function collectPending(): Promise<PendingItem[]> {
    const rows = await queryPending<{ id: string; content: string; type: string; markdown: string; before_agent: string; updated: string; document_title: string | null }>(
        "b.id, b.content, b.type, b.markdown, b.updated, a.value AS before_agent, (SELECT content FROM blocks WHERE id = b.root_id) AS document_title",
    );
    return rows.map(row => ({ tag_title: "Diff", timestamp: row.updated, kind: "agent-edit", title: `${row.document_title?.trim() || row.id} · ${row.content.trim() || (row.type === "p" && !row.markdown.trim() && row.before_agent && row.before_agent !== NEW_BLOCK ? deletedLabel(row.before_agent) : row.id)}`, uri: `siyuan://blocks/${row.id}` }));
}

export function registerPendingDock(plugin: Plugin) {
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
            const rows = new Map<string, { row: HTMLLIElement; timestamp: HTMLTimeElement; title: HTMLDivElement }>();
            const message = (text: string) => {
                rows.clear();
                const row = doc.createElement("li");
                row.className = "b3-list-item b3-list-item--hide-action";
                row.textContent = text;
                list.replaceChildren(row);
            };
            const render = (items: PendingItem[]) => {
                if (!rows.size) list.replaceChildren();
                const ids = new Set(items.map(item => item.uri));
                for (const [id, view] of rows) if (!ids.has(id)) { view.row.remove(); rows.delete(id); }
                if (!items.length) { message("No pending decisions"); return; }
                for (const [index, item] of items.entries()) {
                    let view = rows.get(item.uri);
                    if (!view) {
                        const row = doc.createElement("li");
                        row.className = "b3-list-item b3-list-item--two ontology-pending-item";
                        const header = doc.createElement("button");
                        header.type = "button";
                        header.className = "b3-list-item__first b3-button b3-button--text";
                        header.style.width = "100%";
                        header.style.justifyContent = "flex-start";
                        header.style.padding = "0";
                        header.setAttribute("aria-label", "Go to decide");
                        header.setAttribute("data-uri", item.uri);
                        header.title = item.uri;
                        header.onclick = () => {
                            if (alive && active) openTab({ app: plugin.app, doc: { id: item.uri.slice("siyuan://blocks/".length), action: ["cb-get-hl", "cb-get-focus"] } });
                        };
                        const tag = doc.createElement("span");
                        tag.className = "b3-chip b3-chip--small";
                        tag.textContent = item.tag_title;
                        const timestamp = doc.createElement("time");
                        timestamp.className = "b3-list-item__meta";
                        const space = doc.createElement("span");
                        space.className = "fn__space";
                        header.append(tag, space, timestamp);
                        const title = doc.createElement("div");
                        title.className = "b3-list-item__text";
                        row.append(header, title);
                        view = { row, timestamp, title };
                        rows.set(item.uri, view);
                    }
                    view.timestamp.textContent = item.timestamp.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, "$1-$2-$3 $4:$5:$6");
                    view.timestamp.dateTime = view.timestamp.textContent.replace(" ", "T");
                    view.title.textContent = view.title.title = item.title;
                    if (list.children[index] !== view.row) list.insertBefore(view.row, list.children[index] ?? null);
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
