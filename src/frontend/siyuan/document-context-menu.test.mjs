import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("./document-context-menu.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS },
});

function adapter(locateDocument, sdk, active) {
    const exports = {};
    runInNewContext(outputText, { exports, window: { siyuan: { menus: { menu: { element: { querySelector() { return { remove() {} }; } } } } } }, require(name) {
        assert.equal(name, "siyuan");
        return sdk;
    } });
    return exports.createDocumentContextMenu({ locateDocument }, active);
}

const located = id => ({ box: "notebook", rootID: id });
const position = { x: 240, y: 360 };

test("card and frame owners open the actual native menu with fresh notebook metadata and client coordinates", async () => {
    const lookups = [], menus = [];
    const open = adapter(async id => {
        lookups.push(id);
        return located(id);
    }, { async openDocTreeMenu(options) { menus.push(JSON.parse(JSON.stringify(options))); return true; } });
    for (const id of ["card", "frame-parent"]) await open([id], position);
    assert.deepEqual(lookups, ["card", "frame-parent"]);
    assert.deepEqual(menus, lookups.map(id => ({ position, items: [{ notebookId: "notebook", id }] })));
    await open(["card", "frame-parent", "card"], position);
    assert.deepEqual(lookups, ["card", "frame-parent", "card", "frame-parent"]);
    assert.deepEqual(menus.at(-1), { position, items: [
        { notebookId: "notebook", id: "card" }, { notebookId: "notebook", id: "frame-parent" },
    ] });
});

test("missing public hook reports its name without looking up documents or writing data", async () => {
    const open = adapter(() => assert.fail("no fallback API"), {});
    await assert.rejects(open(["card"], position), /openDocTreeMenu/);
});

test("failed lookup, non-root target and native rejection never open a replacement menu", async () => {
    for (const locate of [async () => { throw new Error("Missing document"); },
        async () => ({ box: "notebook", rootID: "another-root" })]) {
        const open = adapter(locate, { openDocTreeMenu() { assert.fail("invalid lookup"); } });
        await assert.rejects(open(["card"], position), /Missing document|Could not locate/);
    }
    for (const openDocTreeMenu of [async () => false, async () => { throw new Error("Native failure"); }]) {
        const open = adapter(async () => located("card"), { openDocTreeMenu });
        await assert.rejects(open(["card"], position), /could not be opened|Native failure/);
    }
});

test("unload, hidden canvas and superseded lookups cannot open a late menu", async () => {
    let active = false;
    const pending = [], menus = [];
    const open = adapter(id => new Promise(resolve => pending.push({ resolve, id })),
        { async openDocTreeMenu(options) { menus.push(options.items[0].id); return true; } }, () => active);
    await open(["inactive"], position);
    assert.equal(pending.length, 0);
    active = true;
    const first = open(["first"], position), second = open(["second"], position);
    pending[1].resolve(located("second"));
    await second;
    pending[0].resolve(located("first"));
    await first;
    const hidden = open(["hidden"], position);
    active = false;
    pending[2].resolve(located("hidden"));
    await hidden;
    assert.deepEqual(menus, ["second"]);
});
