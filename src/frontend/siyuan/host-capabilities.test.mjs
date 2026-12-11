import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createHostCapabilities, openInstallerInTerminal } from "./desktop.ts";
const require = createRequire(import.meta.url);

test("local browser lists real directories first, distinguishes empty/error, and opens through the native shell", async t => {
    const folder = await mkdtemp(join(tmpdir(), "ontology-file-explorer-"));
    const original = globalThis.window;
    t.after(async () => {
        if (original === undefined) delete globalThis.window;
        else globalThis.window = original;
        await rm(folder, { recursive: true, force: true });
    });
    const opened = [];
    let shellError = "";
    globalThis.window = { require: name => name === "electron" ? { shell: {
        openPath: async path => { opened.push(path); return shellError; },
    } } : require(name) };
    await mkdir(join(folder, "z-folder"));
    await writeFile(join(folder, "a-file.txt"), "read only preview");
    const host = createHostCapabilities({});
    assert.equal("exec" in host, false);
    assert.deepEqual(await host.readDir(folder), [
        { name: "z-folder", path: join(folder, "z-folder"), directory: true },
        { name: "a-file.txt", path: join(folder, "a-file.txt"), directory: false },
    ]);
    assert.deepEqual(await host.readDir(join(folder, "z-folder")), []);
    await assert.rejects(host.readDir(join(folder, "missing")), /ENOENT/);
    await assert.rejects(host.readDir("relative"), /absolute folder/);
    await host.openPath(join(folder, "a-file.txt"));
    await host.openPath(folder);
    assert.deepEqual(opened, [join(folder, "a-file.txt"), folder]);
    shellError = "Cannot open this path";
    assert.equal(await host.openPath(folder), "Cannot open this path");
    globalThis.window = {};
    await assert.rejects(host.readDir(folder), /desktop app/);
    await assert.rejects(host.openPath(folder), /desktop app/);
});

test("installer dispatch uses the actual desktop OS, never macOS Terminal on Linux or Windows", async t => {
    const folder = await mkdtemp(join(tmpdir(), "ontology-install-"));
    const original = globalThis.window;
    t.after(async () => {
        if (original === undefined) delete globalThis.window;
        else globalThis.window = original;
        await rm(folder, { recursive: true, force: true });
    });
    const installer = join(folder, "CEO's installer #1.command");
    await writeFile(installer, "#!/bin/sh\n", { mode: 0o644 });
    let platform = "darwin";
    const launched = [];
    globalThis.window = { require: name => name === "node:os" ? { platform: () => platform }
        : name === "node:child_process" ? { execFile(command, args, options, done) {
            assert.equal(options.windowsHide, true);
            launched.push([command, args]);
            done(command === "xdg-terminal-exec" ? Object.assign(new Error("missing"), { code: "ENOENT" }) : null);
        } } : require(name) };
    await openInstallerInTerminal(installer);
    assert.equal((await stat(installer)).mode & 0o777, 0o700);
    assert.deepEqual(launched.pop(), ["/usr/bin/open", ["-a", "Terminal", "file://" + installer.split("/").map(encodeURIComponent).join("/")]]);
    platform = "linux";
    await openInstallerInTerminal(installer);
    assert.deepEqual(launched.splice(0), [
        ["xdg-terminal-exec", ["--", "sh", installer]], ["x-terminal-emulator", ["-e", "sh", installer]],
    ]);
    platform = "win32";
    const windows = String.raw`C:\Users\CEO's notes\install.ps1`;
    await openInstallerInTerminal(windows);
    const [command, args] = launched.pop();
    assert.equal(command, "powershell.exe");
    assert.match(args.at(-1), /^Start-Process powershell.exe/);
    assert.equal(args.at(-1), 'Start-Process powershell.exe -ArgumentList \'-NoProfile -NoExit -ExecutionPolicy Bypass -File "'
        + windows.replace(/'/g, "''") + '"\'');
    platform = "unsupported";
    await assert.rejects(openInstallerInTerminal(installer), /Copy the installer/);
});
