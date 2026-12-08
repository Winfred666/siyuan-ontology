import type { Plugin } from "siyuan";

export function registerCanvasCopyCommand(plugin: Pick<Plugin, "addCommand">, selection: () => readonly string[],
    copyLinks: (ids: readonly string[]) => Promise<void>, reportError: (error: unknown) => void) {
    const execute = async () => {
        const ids = selection();
        if (!ids.length) return;
        try { await copyLinks(ids); }
        catch (error) { reportError(error); }
    };
    plugin.addCommand({
        langKey: "copyCanvasNodeUris", langText: "Copy selected canvas Markdown links", hotkey: "⌥⌘C",
        when: () => selection().length > 0,
        execute,
    });
}
