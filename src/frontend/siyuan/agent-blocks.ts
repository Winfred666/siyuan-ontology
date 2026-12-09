import { fetchSyncPost, getAllModels, showMessage, type IEventBusMap, type Plugin } from "siyuan";

const BUTTON = "okf-agent-action";
const BLOCKS = '[data-node-id][custom-agent-uri], [data-node-id][bookmark="agent-proposed"]';
const proposed = (block: Element) => block.getAttribute("bookmark") === "agent-proposed";
const uriFor = (block: Element) => {
    const uri = block.getAttribute("custom-agent-uri")?.trim() ?? "";
    return /^[a-z][a-z0-9+.-]*:/i.test(uri) && !/^(javascript|data|vbscript):/i.test(uri) ? uri : "";
};

export function openAgentUri(uri: string, openOpenUiUri: (uri: string) => boolean) {
    if (/^openui:\/\//i.test(uri)) { openOpenUiUri(uri); return; }
    const host = window as Window & { require?: (name: string) => { shell: { openExternal(uri: string): Promise<void> } } };
    if (host.require) {
        void host.require("electron").shell.openExternal(uri).catch(reason => showMessage(String(reason), 5000, "error"));
    } else window.open(uri, "_blank", "noopener,noreferrer");
}

export function registerAgentBlocks(plugin: Plugin, openOpenUiUri: (uri: string) => boolean) {
    const editors = new Map<HTMLElement, () => void>();
    const mount = (editor: HTMLElement) => {
        if (editors.has(editor)) return;
        const buttons = new Set<HTMLButtonElement>();
        const refresh = () => {
            for (const button of buttons) {
                const block = button.closest("[data-node-id]");
                if (!editor.contains(button) || !block || !(button.dataset.action === "confirm" ? proposed(block) : uriFor(block))) { button.remove(); buttons.delete(button); }
            }
            for (const block of editor.querySelectorAll<HTMLElement>(BLOCKS)) {
                const attrs = block.querySelector<HTMLElement>(":scope > .protyle-attr");
                if (!attrs) continue;
                for (const action of ["confirm", "jump"] as const) {
                    const value = action === "confirm" ? proposed(block) : uriFor(block);
                    if (!value) continue;
                    let button = attrs.querySelector<HTMLButtonElement>(`:scope > .okf-agent-${action}`);
                    if (!button) {
                        button = editor.ownerDocument.createElement("button");
                        button.type = "button";
                        button.className = `${BUTTON} okf-agent-${action}`;
                        button.dataset.action = action;
                        button.contentEditable = "false";
                        button.setAttribute("aria-label", action === "confirm" ? "Confirm proposal" : "Open agent source");
                        button.innerHTML = `<svg aria-hidden="true"><use href="#${action === "confirm" ? "iconCheck" : "iconLink"}"></use></svg>`;
                        attrs.append(button);
                    }
                    buttons.add(button);
                    const title = action === "confirm" ? "Confirm proposal" : `Open agent source: ${value}`;
                    if (button.title !== title) button.title = title;
                }
            }
        };
        const confirm = async (block: HTMLElement, button: HTMLButtonElement) => {
            if (button.disabled || !proposed(block)) return;
            button.disabled = true;
            try {
                const result = await fetchSyncPost("/api/attr/setBlockAttrs", { id: block.dataset.nodeId!, attrs: { bookmark: "" } });
                if (result.code !== 0) throw new Error(result.msg || "Could not confirm proposal.");
                if (!buttons.has(button) || !proposed(block)) return;
                block.removeAttribute("bookmark");
                block.querySelector(":scope > .protyle-attr > .protyle-attr--bookmark")?.remove();
                refresh();
            } catch (reason) {
                if (buttons.has(button)) showMessage(String(reason), 5000, "error");
            } finally { button.disabled = false; }
        };
        const interact = (event: MouseEvent) => {
            const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(`.${BUTTON}`) : null;
            if (!button || !buttons.has(button) || event.button !== 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (event.type !== "click") return;
            const block = button.closest<HTMLElement>("[data-node-id]");
            if (!block) return;
            if (button.dataset.action === "confirm") { void confirm(block, button); return; }
            const uri = uriFor(block);
            if (uri) openAgentUri(uri, openOpenUiUri);
        };
        const observer = new MutationObserver(refresh);
        observer.observe(editor, { subtree: true, childList: true, attributes: true, attributeFilter: ["custom-agent-uri", "bookmark"] });
        editor.addEventListener("mousedown", interact, true);
        editor.addEventListener("click", interact, true);
        editors.set(editor, () => {
            observer.disconnect();
            editor.removeEventListener("mousedown", interact, true);
            editor.removeEventListener("click", interact, true);
            for (const button of buttons) button.remove();
            buttons.clear();
        });
        refresh();
    };
    const loaded = ({ detail }: CustomEvent<IEventBusMap["loaded-protyle-static"]>) => {
        for (const [editor, dispose] of editors) if (!editor.isConnected) { dispose(); editors.delete(editor); }
        const editor = detail.protyle.wysiwyg?.element;
        if (editor) mount(editor);
    };
    const destroyed = ({ detail }: CustomEvent<IEventBusMap["destroy-protyle"]>) => {
        const editor = detail.protyle.wysiwyg?.element;
        if (!editor) return;
        editors.get(editor)?.();
        editors.delete(editor);
    };
    const events = ["loaded-protyle-static", "loaded-protyle-dynamic", "switch-protyle"] as const;
    for (const event of events) plugin.eventBus.on(event, loaded);
    plugin.eventBus.on("destroy-protyle", destroyed);
    for (const model of getAllModels().editor) {
        const editor = model.editor.protyle.wysiwyg?.element;
        if (editor) mount(editor);
    }
    return () => {
        for (const event of events) plugin.eventBus.off(event, loaded);
        plugin.eventBus.off("destroy-protyle", destroyed);
        for (const dispose of editors.values()) dispose();
        editors.clear();
    };
}
