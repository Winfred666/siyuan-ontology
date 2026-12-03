import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { resolveNodeIdFromText } from "./resolve-node-id.ts";

const id = "20261203120000-abc1234", rootID = "20261203110000-xyz5678";

test("supported native references resolve inner blocks through the block info API", async t => {
    t.after(() => mock.restoreAll());
    const calls = [];
    mock.method(globalThis, "fetch", async (route, options) => {
        assert.equal(route, "/api/block/getBlockInfo");
        assert.equal(options.method, "POST");
        calls.push(JSON.parse(options.body).id);
        return Response.json({ code: 0, data: { rootID } });
    });
    for (const text of [`siyuan://blocks/${id}`, `siyuan://blocks/${id}?focus=1`,
        `((${id}))`, `((${id} 'label'))`, `${id}.sy`, `/notebook/parent/${id}.sy`,
        `C:\\notes\\${id}.sy`, `  ${id}\n`]) {
        assert.equal(await resolveNodeIdFromText(text), rootID, text);
    }
    assert.equal(calls.length, 8);
    assert.ok(calls.every(value => value === id));
});

test("unrelated text and noncanonical IDs never call the API", async t => {
    t.after(() => mock.restoreAll());
    const fetch = mock.method(globalThis, "fetch", () => { throw new Error("unexpected API request"); });
    for (const text of ["", "plain text", `mentions ${id}`, `https://example.org/${id}`,
        id.toUpperCase(), `siyuan://blocks/${id}extra`, `${id}.sy.bak`, `prefix${id}.sy`]) {
        assert.equal(await resolveNodeIdFromText(text), null, text);
    }
    assert.equal(fetch.mock.callCount(), 0);
});

test("document roots stay unchanged and missing blocks or API failures return null", async t => {
    t.after(() => mock.restoreAll());
    const fetch = mock.method(globalThis, "fetch", async () => Response.json({ code: 0, data: { rootID: id } }));
    assert.equal(await resolveNodeIdFromText(id), id);
    for (const result of [{ code: 3 }, { code: 0, data: {} }, { code: 0, data: { rootID: "invalid" } }]) {
        fetch.mock.mockImplementation(async () => Response.json(result));
        assert.equal(await resolveNodeIdFromText(id), null);
    }
    fetch.mock.mockImplementation(async () => new Response(null, { status: 500 }));
    assert.equal(await resolveNodeIdFromText(id), null);
    fetch.mock.mockImplementation(async () => { throw new Error("offline"); });
    assert.equal(await resolveNodeIdFromText(id), null);
});
