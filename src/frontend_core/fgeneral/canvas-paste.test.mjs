import assert from "node:assert/strict";
import { test, beforeEach, afterEach } from "node:test";
import { listenForCanvasPaste } from "./canvas-paste.ts";

class Target {
    constructor(tag = "div", parent = null, editable = false) {
        Object.assign(this, { tag, parent, editable });
    }
    closest(selector) {
        assert.equal(selector, 'input, textarea, select, [contenteditable="true"]');
        return ["input", "textarea", "select"].includes(this.tag) || this.editable
            ? this : this.parent?.closest(selector) ?? null;
    }
}

const originalElement = Object.getOwnPropertyDescriptor(globalThis, "Element");
beforeEach(() => { globalThis.Element = Target; });
afterEach(() => {
    if (originalElement) Object.defineProperty(globalThis, "Element", originalElement);
    else delete globalThis.Element;
});

function fixture(resolve = () => "opaque:node/one") {
    const document = new EventTarget();
    document.hidden = false;
    let active = true;
    const focused = [], resolved = [];
    const dispose = listenForCanvasPaste(document, () => active, text => {
        resolved.push(text);
        return resolve(text);
    }, id => focused.push(id));
    const paste = (target = new Target(), prevented = false) => {
        const event = new Event("paste", { cancelable: true });
        event.clipboardData = { getData: type => { assert.equal(type, "text/plain"); return "clipboard text"; } };
        event.composedPath = () => [target, document];
        if (prevented) event.preventDefault();
        document.dispatchEvent(event);
        return event;
    };
    return { document, focused, resolved, paste, dispose, setActive: value => { active = value; } };
}

test("editable controls and every editable ancestor bypass resolution", () => {
    const canvas = fixture();
    for (const target of [new Target("input"), new Target("textarea"), new Target("select"),
        new Target("div", null, true), new Target("span", new Target("div", null, true))]) {
        assert.equal(canvas.paste(target).defaultPrevented, false);
    }
    assert.deepEqual(canvas.resolved, []);
    assert.deepEqual(canvas.focused, []);
});

test("inactive tabs, hidden pages and previously handled pastes bypass resolution", () => {
    const canvas = fixture();
    canvas.setActive(false);
    assert.equal(canvas.paste().defaultPrevented, false);
    canvas.setActive(true);
    canvas.document.hidden = true;
    assert.equal(canvas.paste().defaultPrevented, false);
    canvas.document.hidden = false;
    canvas.paste(new Target(), true);
    assert.deepEqual(canvas.resolved, []);
});

test("valid opaque IDs prevent paste and focus; unresolved text stays untouched", () => {
    const canvas = fixture();
    assert.equal(canvas.paste().defaultPrevented, true);
    assert.deepEqual(canvas.resolved, ["clipboard text"]);
    assert.deepEqual(canvas.focused, ["opaque:node/one"]);
    assert.equal(canvas.paste().defaultPrevented, true);
    assert.deepEqual(canvas.focused, ["opaque:node/one", "opaque:node/one"]);
    canvas.dispose();
    canvas.paste();
    assert.equal(canvas.resolved.length, 2);
    assert.equal(fixture(() => null).paste().defaultPrevented, false);
});

test("async resolution focuses only while the same canvas listener is active", async () => {
    let complete;
    const canvas = fixture(() => new Promise(resolve => { complete = resolve; }));
    const event = canvas.paste();
    complete("opaque:async");
    await Promise.resolve();
    assert.equal(event.defaultPrevented, true);
    assert.deepEqual(canvas.focused, ["opaque:async"]);
    for (const leave of [() => canvas.setActive(false), canvas.dispose]) {
        canvas.setActive(true);
        const ignored = canvas.paste();
        leave();
        complete("opaque:late");
        await Promise.resolve();
        assert.equal(ignored.defaultPrevented, false);
        assert.deepEqual(canvas.focused, ["opaque:async"]);
    }
});
