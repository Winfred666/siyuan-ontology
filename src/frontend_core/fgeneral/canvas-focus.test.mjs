import assert from "node:assert/strict";
import { test } from "node:test";
import { focusCanvasNodes } from "./canvas-focus.ts";

test("focus delegates target, selection and full graph fitting with the same readable zoom cap", async () => {
    const calls = [];
    const flow = { fitView: options => { calls.push(options); return Promise.resolve(true); } };
    for (const ids of [["small-text"], ["large-frame"], ["one", "two"], undefined]) {
        assert.equal(await focusCanvasNodes(flow, ids), true);
        assert.deepEqual(calls.at(-1), {
            nodes: ids?.map(id => ({ id })), padding: 0.2, minZoom: 0.01, maxZoom: 1, duration: 300,
        });
    }
});
