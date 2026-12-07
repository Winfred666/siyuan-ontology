import assert from "node:assert/strict";
import test from "node:test";
import { registerCanvasCopyCommand } from "./canvas-commands.ts";
import { selectedDocumentIds } from "../../frontend_core/fcomponent/document-link-drag.ts";
import { nodeUris } from "./document-drag.ts";

test("native link command binds Option+Cmd+C / Alt+Ctrl+C and copies the current ordered document selection", async () => {
    const nodes = ["second", "first", "second"].map(id => ({ selected: true, data: { record: { id } } }));
    nodes.push({ selected: true, hidden: true, data: { record: { id: "hidden" } } },
        { selected: true, data: { masked: true, record: { id: "masked" } } },
        { selected: true, data: { record: { id: "view-only", hasDocument: false } } });
    let ids = selectedDocumentIds(nodes), command;
    const writes = [], errors = [];
    registerCanvasCopyCommand({ addCommand(value) { command = value; } }, () => ids,
        async value => { writes.push(nodeUris(value).join("\n")); }, error => errors.push(error));
    assert.equal(command.hotkey, "⌥⌘C");
    assert.equal(command.when(), true);
    await command.execute();
    assert.deepEqual(writes, ["siyuan://blocks/second\nsiyuan://blocks/first"]);
    ids = ["latest"];
    await command.execute();
    assert.equal(writes.at(-1), "siyuan://blocks/latest");
    ids = [];
    assert.equal(command.when(), false);
    await command.execute();
    assert.equal(writes.length, 2);
    assert.deepEqual(errors, []);
});

test("native command reports clipboard failure", async () => {
    let command;
    const errors = [], denied = new Error("Clipboard denied");
    registerCanvasCopyCommand({ addCommand(value) { command = value; } }, () => ["node"],
        async () => { throw denied; }, error => errors.push(error));
    await command.execute();
    assert.deepEqual(errors, [denied]);
});
