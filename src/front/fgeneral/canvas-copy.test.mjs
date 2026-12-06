import assert from "node:assert/strict";
import { test } from "node:test";
import { canCopyCanvasNodes, listenForCanvasCopy } from "./canvas-copy.ts";

function fixture(copy = () => Promise.resolve()) {
    const surface = new EventTarget();
    surface.ownerDocument = { getSelection: () => ({ isCollapsed: true }) };
    const copied = [], errors = [];
    let ids = ["opaque:node/one"];
    const dispose = listenForCanvasCopy(surface, () => true, () => ids, nodeIds => {
        copied.push(nodeIds);
        return copy(nodeIds);
    }, error => errors.push(error));
    const dispatch = (prevented = false) => {
        const event = new Event("copy", { cancelable: true });
        event.composedPath = () => [];
        if (prevented) event.preventDefault();
        surface.dispatchEvent(event);
        return event;
    };
    return { copied, errors, dispatch, dispose, select: value => { ids = value; } };
}

test("copy eligibility requires an active canvas, noneditable target, collapsed text selection and selected nodes", () => {
    assert.equal(canCopyCanvasNodes(true, false, true, ["opaque:selected"]), true);
    for (const args of [[false, false, true, ["id"]], [true, true, true, ["id"]],
        [true, false, false, ["id"]], [true, false, true, []]]) {
        assert.equal(canCopyCanvasNodes(...args), false);
    }
});

test("native copy preserves the complete current selection; handled events, empty selection and disposal stay untouched", async () => {
    const canvas = fixture();
    assert.equal(canvas.dispatch().defaultPrevented, true);
    canvas.select(["opaque:node/two", "opaque:node/three"]);
    assert.equal(canvas.dispatch().defaultPrevented, true);
    canvas.dispatch(true);
    canvas.select([]);
    assert.equal(canvas.dispatch().defaultPrevented, false);
    canvas.select(["opaque:node/four"]);
    canvas.dispose();
    assert.equal(canvas.dispatch().defaultPrevented, false);
    await Promise.resolve();
    assert.deepEqual(canvas.copied, [["opaque:node/one"], ["opaque:node/two", "opaque:node/three"]]);
});

test("synchronous and asynchronous adapter failures reach existing error feedback", async () => {
    for (const copy of [() => { throw new Error("Clipboard denied"); }, () => Promise.reject(new Error("Clipboard denied"))]) {
        const canvas = fixture(copy);
        canvas.dispatch();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(canvas.errors[0]?.message, "Clipboard denied");
    }
});
