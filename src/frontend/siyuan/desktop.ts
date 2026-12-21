import type * as FS from "node:fs";
import type * as CP from "node:child_process";
import type * as Path from "node:path";
import type * as OS from "node:os";
import type { HostCapabilities } from "../../contracts/host-capabilities";

import type { PluginBackend } from "../../backend/siyuan/backend";

type Shell = { openPath(path: string): Promise<string>; openExternal(href: string): Promise<void> };

function nativeModule<T>(name: string): T {
    const host = window as Window & { require?: (name: string) => unknown };
    if (!host.require) throw new Error("Local capabilities require the SiYuan desktop app.");
    return host.require(name) as T;
}

export async function openExternal(href: string) {
    if (typeof window.require === "function") return nativeModule<{ shell: Shell }>("electron").shell.openExternal(href);
    window.open(href, "_blank", "noopener,noreferrer");
}

export async function openInstallerInTerminal(path: string) {
    const platform = nativeModule<typeof OS>("node:os").platform();
    const run = (command: string, args: string[]) => new Promise<void>((resolve, reject) => {
        nativeModule<typeof CP>("node:child_process").execFile(command, args, { windowsHide: true }, error => error ? reject(error) : resolve());
    });
    if (platform === "darwin") {
        await nativeModule<typeof FS>("node:fs").promises.chmod(path, 0o700);
        return run("/usr/bin/open", ["-a", "Terminal", "file://" + path.split("/").map(encodeURIComponent).join("/")]);
    }
    if (platform === "win32") {
        const args = '-NoProfile -NoExit -ExecutionPolicy Bypass -File "' + path + '"';
        return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
            "Start-Process powershell.exe -ArgumentList '" + args.replace(/'/g, "''") + "'"]);
    }
    if (platform === "linux") {
        for (const [command, prefix] of [
            ["xdg-terminal-exec", ["--"]], ["x-terminal-emulator", ["-e"]],
            ["gnome-terminal", ["--"]], ["konsole", ["-e"]], ["xterm", ["-e"]],
        ] as const) {
            try { return await run(command, [...prefix, "sh", path]); }
            catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
        }
    }
    throw new Error("Could not launch a terminal. Copy the installer command instead.");
}

export function createHostCapabilities(backend: Pick<PluginBackend, "getNodeState" | "setNodeState" | "readDocument">): HostCapabilities {
    return Object.freeze({
        getNodeState: backend.getNodeState, setNodeState: backend.setNodeState, readDocument: backend.readDocument,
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
