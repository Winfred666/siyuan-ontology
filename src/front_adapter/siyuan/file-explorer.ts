import type * as FS from "node:fs";
import type * as Path from "node:path";
import type * as OS from "node:os";
import type { FileExplorerIO } from "../../front/fcomponent/prefab-io";

type Shell = { openPath(path: string): Promise<string> };

function nativeModule<T>(name: string): T {
    const host = window as Window & { require?: (name: string) => unknown };
    if (!host.require) throw new Error("Local files require the SiYuan desktop app.");
    return host.require(name) as T;
}

export const fileExplorerIO: FileExplorerIO = {
    async read(folder, signal) {
        signal.throwIfAborted();
        const fs = nativeModule<typeof FS>("node:fs");
        const path = nativeModule<typeof Path>("node:path");
        const target = folder || nativeModule<typeof OS>("node:os").homedir();
        if (!path.isAbsolute(target)) throw new Error("Enter an absolute folder path.");
        const directory = path.normalize(target);
        const entries = await fs.promises.readdir(directory, { withFileTypes: true });
        signal.throwIfAborted();
        return { path: directory, parentPath: path.dirname(directory),
            entries: entries.filter(entry => entry.isDirectory() || entry.isFile()).map(entry => ({
                name: entry.name, path: path.join(directory, entry.name), directory: entry.isDirectory(),
            })).sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)),
        };
    },
    async open(path) {
        const { shell } = nativeModule<{ shell: Shell }>("electron");
        const error = await shell.openPath(path);
        if (error) throw new Error(error);
    },
};
