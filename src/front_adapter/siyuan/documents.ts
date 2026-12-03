import type { IEventBusMap, Plugin } from "siyuan";

const BLOCK_ID = /^\d{14}-[a-z0-9]{7}$/i;

export function documentId(uri: string): string | undefined {
    return uri.trim().match(/^siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})(?:[?#][^\s]*)?$/i)?.[1];
}

export function registerDocumentMenu(plugin: Pick<Plugin, "eventBus">, reportError: () => void) {
    let active = true;
    const menu = ({ detail }: CustomEvent<IEventBusMap["open-menu-doctree"]>) => {
        if (!active || !["doc", "docs", "items"].includes(detail.type)) return;
        const ids = [...new Set(detail.items.filter(item => item.path.endsWith(".sy"))
            .map(item => item.id).filter(id => BLOCK_ID.test(id)))];
        if (!ids.length) return;
        detail.menu.addItem({
            icon: "iconLink", label: "Copy Node URI",
            click: async () => {
                if (!active) return;
                try { await navigator.clipboard.writeText(ids.map(id => `siyuan://blocks/${id}`).join("\n")); }
                catch { if (active) reportError(); }
            },
        });
    };
    plugin.eventBus.on("open-menu-doctree", menu);
    return () => { active = false; plugin.eventBus.off("open-menu-doctree", menu); };
}
