import { openInputDialog, type IEventBusMap, type Plugin } from "siyuan";
import { pluginBackend } from "./backend";
import { copyDocumentLinks } from "./document-links";

const BLOCK_ID = /^\d{14}-[a-z0-9]{7}$/i;

export function registerDocumentMenu(plugin: Pick<Plugin, "eventBus" | "kernel">, reportError: () => void) {
    const { readNodeMetadata, writeNodeType, readVaultIndex } = pluginBackend(plugin);
    let active = true;
    const menu = ({ detail }: CustomEvent<IEventBusMap["open-menu-doctree"]>) => {
        if (!active || !["doc", "docs", "items"].includes(detail.type)) return;
        const ids = [...new Set(detail.items.filter(item => item.path.endsWith(".sy"))
            .map(item => item.id).filter(id => BLOCK_ID.test(id)))];
        if (!ids.length) return;
        if (ids.length === 1) detail.menu.addItem({
            icon: "iconEdit", label: "Set node type",
            click: async () => {
                try {
                    const { nodeType: value } = await readNodeMetadata(ids[0]);
                    if (!active) return;
                    openInputDialog({
                        title: "Set node type", label: "Semantic type (empty clears it)", value: value ?? "",
                        onConfirm: (next, dialog) => {
                            if (!active) return;
                            void writeNodeType(ids[0], next).then(() => dialog.destroy(), () => {
                                if (active) reportError();
                            });
                        },
                    });
                } catch { if (active) reportError(); }
            },
        });
        detail.menu.addItem({
            icon: "iconLink", label: ids.length > 1 ? "Copy Markdown links" : "Copy Markdown link",
            click: async () => {
                if (!active) return;
                try { await copyDocumentLinks(readVaultIndex, ids); }
                catch { if (active) reportError(); }
            },
        });
    };
    plugin.eventBus.on("open-menu-doctree", menu);
    return () => { active = false; plugin.eventBus.off("open-menu-doctree", menu); };
}
