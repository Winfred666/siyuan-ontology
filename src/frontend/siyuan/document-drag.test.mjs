import assert from "node:assert/strict";
import { test } from "node:test";
import { documentDragIds } from "../../frontend_core/fcomponent/document-link-drag.ts";
import { dragNodeUris, nodeUris, registerDocumentDrag } from "./document-drag.ts";

const ids = ["20261203120000-abc1234", "20261203110000-xyz5678"];
const uris = ids.map(id => `siyuan://blocks/${id}`);
const payload = [["text/plain", uris.join("\n")], ["text/uri-list", uris.join("\r\n")]];
function transfer(entries = []) {
    const values = new Map(entries);
    return { values, effectAllowed: "all", dropEffect: "move",
        getData: type => values.get(type) ?? "", setData: (type, value) => values.set(type, value) };
}

test("selected links export ordered original IDs; an unselected preview exports itself", () => {
    const nodes = ids.map(id => ({ id: "preview:" + id, selected: true, data: { record: { id } } }));
    assert.deepEqual(nodeUris([...ids, ids[0]]), uris);
    const data = transfer();
    dragNodeUris(documentDragIds(nodes, ids[1]), data);
    assert.deepEqual([...data.values], payload);
    assert.equal(data.effectAllowed, "copyLink");
    assert.deepEqual(documentDragIds(nodes, "unselected-original"), ["unselected-original"]);
});

test("explorer augmentation preserves native payload/effects and disposes its listener", t => {
    const previous = globalThis.Element;
    globalThis.Element = class { closest() { return this; } };
    t.after(() => { if (previous) globalThis.Element = previous; else delete globalThis.Element; });
    const native = [["application/siyuan-documents", JSON.stringify({ ids })], ["application/siyuan-file", ids.join(",")]];
    const data = transfer(native), doc = new EventTarget(), dispose = registerDocumentDrag(doc);
    const event = new Event("dragstart", { cancelable: true });
    Object.defineProperties(event, { target: { value: new Element() }, dataTransfer: { value: data } });
    doc.dispatchEvent(event);
    assert.deepEqual([...data.values], [...native, ...payload]);
    assert.deepEqual([data.effectAllowed, data.dropEffect, event.defaultPrevented], ["all", "move", false]);
    dispose();
    data.values.delete("text/plain");
    doc.dispatchEvent(event);
    assert.equal(data.values.has("text/plain"), false);
});
