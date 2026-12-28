import { useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Check, ChevronDown, ChevronRight, FilePlus2, FolderInput, FolderMinus, Link, Minus, Pencil, Plus, Undo2 } from "lucide-react";
import { fetchSyncPost, getFrontend, openMobileFileById, openTab, showMessage, type IEventBusMap, type Plugin } from "siyuan";
import type { PendingDecision, PendingItem } from "../../contracts/pending-batch";
import { registerAgentBlocks } from "./agent-blocks";
import { deletedLabel } from "./agent-snapshot";
import type { CharRange } from "./agent-text-diff";
import { NativeDocumentIcon } from "./document-icon";
import { registerPendingCapabilities } from "./pending-capabilities";
import { canReject, decideVisible, filterPendingCards, inlineItems, listActive, listPendingCards, reviewChanges, type Change } from "./pending-review";

const localDate = new Intl.DateTimeFormat();
const localTime = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

const actions = {
    new_block: [Plus, "Added subtree"], edit_block: [Pencil, "Updated subtree"], delete_block: [Minus, "Deleted subtree"],
    new_document: [FilePlus2, "Created"], move_document: [FolderInput, "Moved"], delete_document: [FolderMinus, "Deleted"],
} as const;

function marked(text: string, ranges: CharRange[], Mark: "ins" | "del") {
    let offset = 0;
    const parts = ranges.flatMap(([start, end]) => {
        const plain = text.slice(offset, start);
        offset = end;
        return [plain, <Mark key={start}>{text.slice(start, end)}</Mark>];
    });
    return [...parts, text.slice(offset)];
}

type Apply = (decision: PendingDecision["decision"]) => void;

export function DecisionButtons({ all = false, rejectable, busy, apply }: {
    all?: boolean; rejectable: boolean; busy: boolean; apply: Apply;
}) {
    const accept = all ? "Accept all" : rejectable ? "Accept" : "Confirm";
    const reject = all ? "Reject all" : "Reject";
    return <div className="ontology-pending-actions">
        <button type="button" disabled={busy} aria-label={accept} title={accept}
            onClick={() => apply("accept")}><Check size={15} /></button>
        {rejectable && <button type="button" disabled={busy} aria-label={reject} title={reject}
            onClick={() => apply("reject")}><Undo2 size={15} /></button>}
    </div>;
}

export function Preview({ change, open }: { change: Change; open: () => void }) {
    const { action } = change.target;
    const [Icon, notification] = actions[action];
    const description = canReject(change) ? action.replace("_", " ") : notification;
    const title = `${description} · ${change.label}`;
    const after = "diff" in change && (change.after ? marked(change.after, change.diff.added, "ins")
        : action === "delete_block" && <ins>{deletedLabel(change.before)}</ins>);
    return <>
        <button type="button" className="ontology-pending-target" title={title} disabled={!change.navigable} onClick={open}>
            <Icon size={14} aria-label={action.replace("_", " ")} />
            {"diff" in change ? <span className="ontology-pending-diff">
                {change.before && <span aria-label="Before">{marked(change.before, change.diff.removed, "del")}</span>}
                {after && <span aria-label="After">{after}</span>}
                {!change.before && !after && "Empty block"}
            </span> : <span>{title}</span>}
        </button>
        {"error" in change && <div role="alert">{change.error}</div>}
    </>;
}

interface CardProps {
    batch: Awaited<ReturnType<typeof listPendingCards>>[number];
    plugin: Plugin;
    focus?: { batchId: string; blockId?: string };
    openLink: (uri: string) => void;
    refresh: () => void;
}

export function BatchCard({ batch, plugin, focus, openLink, refresh }: CardProps) {
    const [expanded, expand] = useState(false);
    const [jump, setJump] = useState<CardProps["focus"]>();
    const [changes, setChanges] = useState<Map<string, Change>>();
    const [loadError, setLoadError] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const { batch_id, reason, agent_uri, items, summary, source } = batch;
    const frontend = getFrontend();
    const mobile = frontend === "browser-mobile" || frontend === "mobile";
    const createdBase36 = /^([0-9a-z]{8})-[0-9a-z]+$/.exec(batch_id)?.[1];
    const created = createdBase36 && new Date(parseInt(createdBase36, 36));
    useEffect(() => {
        if (focus) { expand(true); setJump(focus); }
    }, [focus]);
    useEffect(() => {
        if (!expanded) return;
        let alive = true;
        void reviewChanges(plugin, batch).then(value => {
            if (alive) { setChanges(new Map(value.map(change => [change.item_id, change]))); setLoadError(""); }
        }, reason => { if (alive) { setChanges(undefined); setLoadError(String(reason)); } });
        return () => { alive = false; };
    }, [plugin, batch, expanded]);

    function reveal(row: HTMLElement | null) {
        if (!row) return;
        row.querySelector<HTMLButtonElement>(".ontology-pending-target, .ontology-pending-toggle")?.focus({ preventScroll: true, focusVisible: true });
        row.scrollIntoView({ block: "center" });
        setJump(undefined);
    }

    async function inspect(id: string) {
        const result = await fetchSyncPost("/api/block/checkBlockExist", { id });
        if (result.code !== 0 || !result.data) return refresh();
        // TODO: Remove this branch when SiYuan supports openTab on mobile.
        if (mobile) {
            return openMobileFileById(plugin.app, id, ["cb-get-context", "cb-get-focus"]);
        }
        await openTab({ app: plugin.app, doc: { id, action: ["cb-get-context", "cb-get-focus"] } });
    }

    async function apply(decision: PendingDecision["decision"], item?: PendingItem) {
        setBusy(true);
        setError("");
        try {
            const selection = item && canReject(item) ? item.target.id : { batch_id, items: item ? [item] : items };
            await decideVisible(plugin, selection, decision, batch_id);
            expand(true);
        } catch (reason) {
            setError(String(reason));
        } finally {
            setBusy(false);
            refresh();
        }
    }
    const failed = items.filter(({ decision }) => decision.status === "pending" && decision.error);
    return <article className="ontology-pending-card" data-batch={batch_id} aria-label={reason} aria-busy={busy}>
        <header ref={jump && !jump.blockId ? reveal : undefined}>
            <button className="ontology-pending-toggle" type="button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
                <span title={reason}>
                    {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {reason}
                </span>
                <small>
                    <span title={summary}>{summary}</span>
                    {created && <time dateTime={created.toISOString()}>{localDate.format(created)} {localTime.format(created)}</time>}
                </small>
            </button>
            <DecisionButtons all rejectable={items.some(canReject)} busy={busy} apply={apply} />
            <button className="ontology-pending-source" type="button" aria-label="Open agent source"
                title={source ? `${source.title}\n${agent_uri}` : agent_uri} onClick={() => openLink(agent_uri)}>
                {source ? <NativeDocumentIcon icon={source.icon} size={15} /> : <Link size={15} />}
            </button>
        </header>
        {error && <div role="alert">{error}</div>}
        {expanded && loadError && <div role="alert">{loadError}</div>}
        {!expanded && failed.length > 0 && <div role="alert">{failed.length} decision{failed.length === 1 ? "" : "s"} failed</div>}
        {expanded && !changes && !loadError && "Loading changes…"}
        {expanded && items.map(item => {
            const change = changes?.get(item.item_id);
            return <section key={item.item_id} data-item={item.item_id}
                ref={change && item.target.id === jump?.blockId ? reveal : undefined}>
                {change && <Preview change={change} open={() => void inspect(item.target.id)} />}
                {change && <DecisionButtons rejectable={canReject(item)} busy={busy}
                    apply={decision => apply(decision, item)} />}
                {item.decision.status === "pending" && item.decision.error && <div role="alert">{item.decision.error}</div>}
            </section>;
        })}
    </article>;
}

export function registerPendingDock(plugin: Plugin, openLink: CardProps["openLink"]) {
    let active = true, request = 0, loading = false, queued = false;
    let focus: CardProps["focus"];
    const views = new Map<Element, Root>();
    const destroy = (element: Element) => {
        views.get(element)?.unmount();
        views.delete(element);
        element.querySelector(".ontology-pending")?.remove();
    };

    let inline = inlineItems([]);
    const refresh = async () => {
        if (!active || (!views.size && !blocks.needed())) return;
        const version = ++request;
        loading = true;
        queued = false;
        try {
            const current = await listActive(plugin);
            if (!active || version !== request) return;
            inline = inlineItems(current);
            blocks.sync();
            if (!views.size) return;
            const batches = await listPendingCards(plugin, current);
            if (!active || version !== request) return;
            if (focus?.blockId) {
                const owner = inline.get(focus.blockId);
                focus = owner && { batchId: owner.batch, blockId: focus.blockId };
            }
            if (focus && !batches.some(batch => batch.batch_id === focus?.batchId)) showMessage("This batch is no longer pending.");
            const folders = [...new Set(batches.flatMap(batch => batch.items.map(item => item.folder)))].filter(Boolean).sort();
            for (const [element, root] of views) {
                const filter = element.querySelector("select")!;
                const selected = focus ? "" : filter.value;
                filter.disabled = !folders.length;
                filter.replaceChildren(new Option("All folders", ""), ...folders.map(path => new Option(path, path, false, path === selected)));
                const render = () => {
                    const cards = filterPendingCards(batches, filter.value);
                    root.render(cards.length ? cards.map(batch =>
                        <BatchCard key={batch.batch_id} batch={batch} plugin={plugin} refresh={refresh}
                            focus={batch.batch_id === focus?.batchId ? focus : undefined} openLink={openLink} />) : "No pending decisions");
                };
                filter.onchange = render;
                render();
            }
            focus = undefined;
        } catch (reason) {
            if (active && version === request) for (const [element, root] of views) {
                element.querySelector("select")!.disabled = true;
                root.render(<div role="alert">{String(reason)}</div>);
            }
        } finally {
            if (version === request) {
                loading = false;
                if (queued) void refresh();
            }
        }
    };
    const schedule = () => {
        if (loading) queued = true;
        else void refresh();
    };
    const changed = ({ detail }: CustomEvent<IEventBusMap["ws-main"]>) => {
        if (detail.cmd === "databaseIndexCommit" || detail.cmd === "transactions") schedule();
    };
    const open = (batchId: string, blockId?: string) => {
        if (!active) return;
        focus = { batchId, blockId };
        const type = plugin.name + dock.id;
        const mobileTab = document.querySelector(`[data-mobile-plugin-dock-tab="${type}"]`);
        if (mobileTab) {
            mobileTab.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            document.getElementById(mobileTab.closest("#sidebarRight") ? "toolbarSidebarRight" : "toolbarSidebarLeft")?.click();
        } else if (![...views.keys()].some(element => element.getClientRects().length)) {
            document.querySelector<HTMLElement>(`.dock__item[data-type="${type}"]`)?.click();
        }
        void refresh();
    };
    const link = (event: CustomEvent<IEventBusMap["open-siyuan-url-plugin"]>) => {
        const id = /^siyuan:\/\/plugins\/ontology\/pending\?batch=([\w-]+)$/.exec(event.detail.url)?.[1];
        if (id) { event.preventDefault(); open(id); }
    };
    const blocks = registerAgentBlocks(plugin, openLink, { open, get inline() { return inline; }, refresh, schedule });
    registerPendingCapabilities(plugin, refresh);
    plugin.eventBus.on("open-siyuan-url-plugin", link);
    plugin.eventBus.on("ws-main", changed);
    plugin.eventBus.on("sync-end", schedule);
    const dock = plugin.addDock({
        type: "ontology_pending",
        config: { position: "RightBottom", size: { width: 320, height: 0 }, icon: "iconCheck", title: "Pending", show: true },
        data: {},
        init() {
            if (!active) return;
            destroy(this.element);
            this.element.innerHTML = `<div class="fn__flex-column ontology-pending">
                <div class="block__icons">
                    <div class="block__logo"><svg class="block__logoicon"><use href="#iconCheck"></use></svg>Pending</div>
                    <select class="b3-select fn__flex-1" style="min-width:0" aria-label="Filter Pending by folder"></select>
                    <button type="button" class="block__icon ariaLabel" aria-label="Refresh Pending"><svg><use href="#iconRefresh"></use></svg></button>
                    <span data-type="min" class="block__icon ariaLabel" aria-label="Hide Pending"><svg><use href="#iconMin"></use></svg></span>
                </div>
                <div class="fn__flex-1 ontology-pending-list" aria-label="Pending decisions"></div>
            </div>`;
            this.element.querySelector("button")!.onclick = refresh;
            const root = createRoot(this.element.querySelector(".ontology-pending-list")!);
            views.set(this.element, root);
            root.render("Loading Pending…");
            void refresh();
        },
        destroy() { destroy(this.element); },
    });
    return { dispose() {
        blocks.dispose();
        active = false;
        plugin.eventBus.off("open-siyuan-url-plugin", link);
        plugin.eventBus.off("ws-main", changed);
        plugin.eventBus.off("sync-end", schedule);
        for (const element of views.keys()) destroy(element);
    } };
}
