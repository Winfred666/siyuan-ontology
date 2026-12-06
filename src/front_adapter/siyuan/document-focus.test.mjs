import assert from "node:assert/strict";
import { test } from "node:test";
import { createDocumentFocus, observeDocumentTab } from "./document-focus.ts";

test("native and prefab activations replay the current document when the canvas returns", () => {
    const focus = createDocumentFocus("native");
    const received = [];
    const stop = focus.subscribe(id => received.push(id));
    focus.activate("http-prefab");
    stop();
    focus.activate("fullscreen-prefab");
    assert.deepEqual(received, ["native", "http-prefab"]);
    const stopAgain = focus.subscribe(id => received.push(id));
    assert.deepEqual(received, ["native", "http-prefab", "fullscreen-prefab"]);
    stopAgain();
    focus.dispose();
    focus.subscribe(id => received.push(id));
    assert.equal(received.length, 3);
});

test("tab focus follows host header activation without touching its renderer and disconnects", () => {
    const original = globalThis.MutationObserver;
    let notify, connected = true, focused = false;
    const headElement = { classList: { contains: value => { assert.equal(value, "item--focus"); return focused; } } };
    globalThis.MutationObserver = class {
        constructor(callback) { notify = callback; }
        observe(element, options) {
            assert.equal(element, headElement);
            assert.deepEqual(options, { attributes: true, attributeFilter: ["class", "data-activetime"] });
        }
        disconnect() { connected = false; }
    };
    try {
        let calls = 0;
        const stop = observeDocumentTab({ headElement }, () => calls++);
        assert.equal(calls, 0);
        focused = true;
        notify();
        assert.equal(calls, 1);
        focused = false;
        notify();
        assert.equal(calls, 1);
        stop();
        assert.equal(connected, false);
    } finally {
        if (original) globalThis.MutationObserver = original;
        else delete globalThis.MutationObserver;
    }
});
