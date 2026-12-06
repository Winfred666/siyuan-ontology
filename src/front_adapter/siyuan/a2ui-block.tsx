import { createRoot } from "react-dom/client";
import type { Plugin } from "siyuan";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import { A2UIInline } from "../../front/fcomponent/a2ui-inline";
import { A2UIError } from "../../front/fcomponent/a2ui-error";
import { WebPortal } from "./web-portal";

const INITIAL_CONTENT = JSON.stringify([{
    version: "1.0", createSurface: { surfaceId: "main", dataModel: { text: "" }, components: [
        { id: "root", component: "Column", children: ["title", "input"] },
        { id: "title", component: "Text", text: "A2UI" },
        { id: "input", component: "TextField", label: "Text", value: { "@path": "/text" } },
    ] },
}], null, 2);

export function registerA2UIBlocks(plugin: Plugin, host: HostCapabilities, openInTab: (id: string) => void) {
    plugin.customBlockRenders.a2ui = {
        render({ element, content, setContent }) {
            element.classList.add("okf-root");
            const root = createRoot(element);
            const nodeId = element.closest<HTMLElement>(".protyle[data-node-id]")?.dataset.nodeId;
            const writable = !window.siyuan.config?.readonly && !window.siyuan.isPublish &&
                element.closest(".protyle-wysiwyg")?.getAttribute("contenteditable") !== "false";
            root.render(nodeId ? <A2UIInline nodeId={nodeId} content={content} setContent={setContent}
                host={host} WebPortal={WebPortal} writable={writable} openInTab={openInTab} />
                : <A2UIError error="Could not resolve the A2UI document." />);
            return () => root.unmount();
        },
    };
    plugin.addBreadcrumbButton({ id: "insert-a2ui", icon: "iconAdd", title: "Insert A2UI block",
        callback(event, protyle) {
            event.preventDefault();
            if (protyle.disabled || !protyle.lute) return;
            const info = `${encodeURIComponent(plugin.name)}/${encodeURIComponent("a2ui")}`;
            protyle.getInstance().insert(protyle.lute.Md2BlockDOM(`;;;${info}\n${INITIAL_CONTENT}\n;;;`), true);
        },
    });
}
