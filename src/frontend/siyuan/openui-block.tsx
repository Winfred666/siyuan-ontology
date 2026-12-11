import { createRoot } from "react-dom/client";
import type { Plugin } from "siyuan";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { OpenUIInline } from "../../frontend_core/fcomponent/openui-inline";
import { ViewError } from "../../frontend_core/fcomponent/view-error";
import { WebPortal } from "./web-portal";

const INITIAL_CONTENT = 'root = Stack([Text("OpenUI"), Input("text", "Text", $text)])\n$text = ""';

export function registerOpenUIBlocks(plugin: Plugin, host: HostCapabilities, openInTab: (id: string) => void) {
    plugin.customBlockRenders.openui = {
        render({ element, content, setContent }) {
            element.classList.add("ontology-root");
            const root = createRoot(element);
            const nodeId = element.closest<HTMLElement>(".protyle[data-node-id]")?.dataset.nodeId;
            const writable = !window.siyuan.config?.readonly && !window.siyuan.isPublish &&
                element.closest(".protyle-wysiwyg")?.getAttribute("contenteditable") !== "false";
            const blockId = element.closest<HTMLElement>('[data-type="NodeCustomBlock"]')?.dataset.nodeId;
            root.render(nodeId && blockId ? <OpenUIInline nodeId={nodeId} blockId={blockId} content={content} setContent={setContent}
                host={host} WebPortal={WebPortal} writable={writable} openInTab={openInTab} />
                : <ViewError error="Could not resolve the OpenUI document." />);
            return () => root.unmount();
        },
    };
    plugin.addBreadcrumbButton({ id: "insert-openui", icon: "iconAdd", title: "Insert OpenUI block",
        callback(event, protyle) {
            event.preventDefault();
            if (protyle.disabled || !protyle.lute) return;
            const info = `${encodeURIComponent(plugin.name)}/${encodeURIComponent("openui")}`;
            protyle.getInstance().insert(protyle.lute.Md2BlockDOM(`;;;${info}\n${INITIAL_CONTENT}\n;;;`), true);
        },
    });
}
