import type * as FS from "node:fs";
import type * as Path from "node:path";
import type { HostCapabilities } from "../../contracts/host-capabilities";

import type { PluginBackend } from "../../backend/siyuan/backend";

type Shell = { openPath(path: string): Promise<string> };

function nativeModule<T>(name: string): T {
    const host = window as Window & { require?: (name: string) => unknown };
    if (!host.require) throw new Error("Local capabilities require the SiYuan desktop app.");
    return host.require(name) as T;
}

export function createHostCapabilities(exec: HostCapabilities["exec"], backend: Pick<PluginBackend, "getNodeState" | "setNodeState" | "readDocument">): HostCapabilities {
    return Object.freeze({
        getNodeState: backend.getNodeState, setNodeState: backend.setNodeState, readDocument: backend.readDocument,
        exec,
        async readDir(folder) {
            const fs = nativeModule<typeof FS>("node:fs");
            const path = nativeModule<typeof Path>("node:path");
            if (!path.isAbsolute(folder)) throw new Error("Enter an absolute folder path.");
            const directory = path.normalize(folder);
            const entries = await fs.promises.readdir(directory, { withFileTypes: true });
            return entries.filter(entry => entry.isDirectory() || entry.isFile()).map(entry => ({
                name: entry.name, path: path.join(directory, entry.name), directory: entry.isDirectory(),
            })).sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
        },
        async openPath(path) {
            return nativeModule<{ shell: Shell }>("electron").shell.openPath(path);
        },
    } satisfies HostCapabilities);
}
