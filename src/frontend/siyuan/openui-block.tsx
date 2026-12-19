import { createRoot } from "react-dom/client";
import type { Plugin } from "siyuan";
import type { OpenUIHost } from "../../frontend_core/fcomponent/runtime-host";
import { OpenUIInline } from "../../frontend_core/fcomponent/openui-inline";
import { ViewError } from "../../frontend_core/fcomponent/view-error";

const INITIAL_CONTENT = 'root = Stack([Text("text", "OpenUI"), Input("text", "Text", "text", null, $text)])\n$text = ""';

export function canInteract(editor: Element | null) {
    if (window.siyuan.config?.readonly || window.siyuan.isPublish) return false;
    const locked = editor?.getAttribute("data-readonly");
    return locked == null ? editor?.getAttribute("contenteditable") !== "false" : locked === "false";
}

export function registerOpenUIBlocks(plugin: Plugin, host: OpenUIHost, openInTab: (id: string) => void) {
    plugin.customBlockRenders.openui = {
        render({ element, content, setContent }) {
            element.classList.add("ontology-root");
            const root = createRoot(element);
            const nodeId = element.closest<HTMLElement>(".protyle[data-node-id]")?.dataset.nodeId;
            const editor = element.closest(".protyle-wysiwyg");
            const blockId = element.closest<HTMLElement>('[data-type="NodeCustomBlock"]')?.dataset.nodeId;
            if (!nodeId || !blockId || !editor) {
                root.render(<ViewError error="Could not resolve the OpenUI document." />);
                return () => root.unmount();
            }
            const render = () => {
                const interactive = canInteract(editor);
                const writable = interactive && editor.getAttribute("contenteditable") === "true";
                root.render(<OpenUIInline nodeId={nodeId} blockId={blockId} content={content} setContent={setContent}
                    host={host} interactive={interactive} writable={writable} openInTab={openInTab} />);
            };
            const observer = new MutationObserver(render);
            observer.observe(editor, { attributeFilter: ["data-readonly", "contenteditable"] });
            render();
            return () => { observer.disconnect(); root.unmount(); };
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
