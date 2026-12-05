import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("./document-context-menu.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.CommonJS },
});

function adapter(fetch, sdk, active) {
    const exports = {};
    runInNewContext(outputText, { exports, fetch, require(name) {
        assert.equal(name, "siyuan");
        return sdk;
    } });
    return exports.createDocumentContextMenu(active);
}

const located = id => Response.json({ code: 0, data: { box: "notebook", rootID: id } });
const position = { x: 240, y: 360 };

test("card and frame owners open the actual native menu with fresh notebook metadata and client coordinates", async () => {
    const lookups = [], menus = [];
    const open = adapter(async (route, options) => {
        assert.equal(route, "/api/block/getBlockInfo");
        assert.equal(options.method, "POST");
        const { id } = JSON.parse(options.body);
        lookups.push(id);
        return located(id);
    }, { async openDocTreeMenu(options) { menus.push(JSON.parse(JSON.stringify(options))); return true; } });
    for (const id of ["card", "frame-parent"]) await open(id, position);
    assert.deepEqual(lookups, ["card", "frame-parent"]);
    assert.deepEqual(menus, lookups.map(id => ({ position, items: [{ notebookId: "notebook", id }] })));
});

test("missing public hook reports its name without looking up documents or writing data", async () => {
    const open = adapter(() => assert.fail("no fallback API"), {});
    await assert.rejects(open("card", position), /openDocTreeMenu/);
});

test("failed lookup, non-root target and native rejection never open a replacement menu", async () => {
    for (const response of [new Response(null, { status: 500 }),
        Response.json({ code: -1, msg: "Missing document" }),
        Response.json({ code: 0, data: { box: "notebook", rootID: "another-root" } })]) {
        const open = adapter(async () => response, { openDocTreeMenu() { assert.fail("invalid lookup"); } });
        await assert.rejects(open("card", position), /HTTP 500|Missing document|Could not locate/);
    }
    for (const openDocTreeMenu of [async () => false, async () => { throw new Error("Native failure"); }]) {
        const open = adapter(async () => located("card"), { openDocTreeMenu });
        await assert.rejects(open("card", position), /could not be opened|Native failure/);
    }
});

test("unload, hidden canvas and superseded lookups cannot open a late menu", async () => {
    let active = false;
    const pending = [], menus = [];
    const open = adapter((_, options) => new Promise(resolve => pending.push({ resolve, id: JSON.parse(options.body).id })),
        { async openDocTreeMenu(options) { menus.push(options.items[0].id); return true; } }, () => active);
    await open("inactive", position);
    assert.equal(pending.length, 0);
    active = true;
    const first = open("first", position), second = open("second", position);
    pending[1].resolve(located("second"));
    await second;
    pending[0].resolve(located("first"));
    await first;
    const hidden = open("hidden", position);
    active = false;
    pending[2].resolve(located("hidden"));
    await hidden;
    assert.deepEqual(menus, ["second"]);
});
