import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createHostCapabilities } from "./desktop.ts";
const require = createRequire(import.meta.url);

test("local browser lists real directories first, distinguishes empty/error, and opens through the native shell", async t => {
    const folder = await mkdtemp(join(tmpdir(), "okf-file-explorer-"));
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
    const host = createHostCapabilities(async () => { throw new Error("No action installed"); }, {});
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
