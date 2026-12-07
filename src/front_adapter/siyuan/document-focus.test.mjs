import assert from "node:assert/strict";
import { test } from "node:test";
import { createDocumentFocus, observeDocumentTab } from "./document-focus.ts";

test("unchanged activations are silent but native/prefab changes and visibility replay still notify", () => {
    const focus = createDocumentFocus("native");
    const received = [];
    const stop = focus.subscribe(id => received.push(id));
    focus.activate("native");
    focus.activate("http-prefab");
    focus.activate("http-prefab");
    stop();
    focus.activate("fullscreen-prefab");
    assert.deepEqual(received, ["native", "http-prefab"]);
    const stopAgain = focus.subscribe(id => received.push(id));
    assert.deepEqual(received, ["native", "http-prefab", "fullscreen-prefab"]);
    focus.activate("fullscreen-prefab");
    stopAgain();
    const stopReplay = focus.subscribe(id => received.push(id));
    assert.deepEqual(received, ["native", "http-prefab", "fullscreen-prefab", "fullscreen-prefab"]);
    focus.activate("native");
    assert.deepEqual(received, ["native", "http-prefab", "fullscreen-prefab", "fullscreen-prefab", "native"]);
    stopReplay();
    focus.dispose();
    focus.subscribe(id => received.push(id));
    assert.equal(received.length, 5);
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
