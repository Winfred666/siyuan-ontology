import type { Plugin } from "siyuan";

export function registerCanvasCopyCommand(plugin: Pick<Plugin, "addCommand">, selection: () => readonly string[],
    copyNodeUri: (ids: readonly string[]) => Promise<void>, reportError: (error: unknown) => void) {
    plugin.addCommand({
        langKey: "copyCanvasNodeUris", langText: "Copy selected canvas node links", hotkey: "⌥⌘C",
        when: () => selection().length > 0,
        execute: async () => {
            const ids = selection();
            if (!ids.length) return;
            try { await copyNodeUri(ids); }
            catch (error) { reportError(error); }
        },
    });
}
