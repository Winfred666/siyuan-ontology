import type * as FS from "node:fs";
import type * as Path from "node:path";
import type { HostCapabilities } from "../../contracts/host-capabilities";

import { getNodeState, setNodeState } from "./node-state";

type Shell = { openPath(path: string): Promise<string> };

function nativeModule<T>(name: string): T {
    const host = window as Window & { require?: (name: string) => unknown };
    if (!host.require) throw new Error("Local capabilities require the SiYuan desktop app.");
    return host.require(name) as T;
}

export function createHostCapabilities(exec: HostCapabilities["exec"]): HostCapabilities {
    return Object.freeze({
        ...{ getNodeState, setNodeState },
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
        async readDocument(id) {
            if (!/^\d{14}-[a-z0-9]{7}$/i.test(id)) throw new Error("A native document ID is required.");
            const response = await fetch("/api/export/exportMdContent", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
            });
            if (!response.ok) throw new Error(`Could not read document (HTTP ${response.status}).`);
            const result = await response.json() as { code: number; msg: string; data?: { content?: string } };
            if (result.code !== 0) throw new Error(result.msg || "Could not read document.");
            return result.data?.content ?? null;
        },
    } satisfies HostCapabilities);
}
