import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./file-explorer.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
});
const { fileExplorerIO } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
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
    } } : name === "node:os" ? { homedir: () => folder } : require(name) };
    await mkdir(join(folder, "z-folder"));
    await writeFile(join(folder, "a-file.txt"), "read only preview");
    const signal = new AbortController().signal;
    const listing = await fileExplorerIO.read("", signal);
    assert.equal(listing.path, folder);
    assert.equal(listing.parentPath, dirname(folder));
    assert.deepEqual(listing.entries, [
        { name: "z-folder", path: join(folder, "z-folder"), directory: true },
        { name: "a-file.txt", path: join(folder, "a-file.txt"), directory: false },
    ]);
    assert.deepEqual((await fileExplorerIO.read(join(folder, "z-folder"), signal)).entries, []);
    await assert.rejects(fileExplorerIO.read(join(folder, "missing"), signal), /ENOENT/);
    await assert.rejects(fileExplorerIO.read("relative", signal), /absolute folder/);
    await assert.rejects(fileExplorerIO.read(folder, AbortSignal.abort()), { name: "AbortError" });
    await fileExplorerIO.open(join(folder, "a-file.txt"));
    await fileExplorerIO.open(folder);
    assert.deepEqual(opened, [join(folder, "a-file.txt"), folder]);
    shellError = "Cannot open this path";
    await assert.rejects(fileExplorerIO.open(folder), /Cannot open this path/);
    globalThis.window = {};
    await assert.rejects(fileExplorerIO.read("", signal), /desktop app/);
    await assert.rejects(fileExplorerIO.open(folder), /desktop app/);
});
