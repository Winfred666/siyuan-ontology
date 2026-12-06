import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { listenForCanvasCopy } from "./canvas-copy.ts";

class Target extends EventTarget {
    constructor(selector = "", parent = null) {
        super();
        Object.assign(this, { selector, parent });
    }
    closest(selectors) {
        return selectors.split(", ").includes(this.selector) ? this : this.parent?.closest(selectors) ?? null;
    }
    contains(target) { return target === this || !!target && this.contains(target.parent); }
}

const originalElement = Object.getOwnPropertyDescriptor(globalThis, "Element");
beforeEach(() => { globalThis.Element = Target; });
afterEach(() => {
    if (originalElement) Object.defineProperty(globalThis, "Element", originalElement);
    else delete globalThis.Element;
});

function fixture(copy) {
    const surface = new Target();
    const selection = { isCollapsed: true };
    const document = { hidden: false, activeElement: surface, getSelection: () => selection };
    surface.ownerDocument = document;
    let active = true, id = "opaque:node/one";
    const copied = [], errors = [];
    const dispose = listenForCanvasCopy(surface, () => active, () => id, nodeId => {
        copied.push(nodeId);
        return copy?.(nodeId) ?? Promise.resolve();
    }, error => errors.push(error));
    const key = (values = {}, target = surface) => {
        const event = new Event("keydown", { cancelable: true });
        Object.assign(event, { key: "c", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false }, values);
        event.composedPath = () => [target, surface, document];
        let stopped = false;
        event.stopPropagation = () => { stopped = true; };
        surface.dispatchEvent(event);
        return { prevented: event.defaultPrevented, stopped };
    };
    return { surface, document, selection, copied, errors, key, dispose,
        setActive: value => { active = value; }, select: value => { id = value; } };
}

const untouched = { prevented: false, stopped: false };

test("Cmd/Ctrl+C copies the current selected node through the adapter and consumes only that shortcut", () => {
    const canvas = fixture();
    assert.deepEqual(canvas.key(), { prevented: true, stopped: true });
    canvas.select("opaque:node/two");
    canvas.document.activeElement = new Target("", canvas.surface);
    assert.deepEqual(canvas.key({ metaKey: false, ctrlKey: true, key: "C" }), { prevented: true, stopped: true });
    assert.deepEqual(canvas.copied, ["opaque:node/one", "opaque:node/two"]);
    for (const values of [{ key: "x" }, { metaKey: false }, { altKey: true }, { shiftKey: true }, { isComposing: true }]) {
        assert.deepEqual(canvas.key(values), untouched);
    }
    canvas.dispose();
    assert.deepEqual(canvas.key(), untouched);
    assert.equal(canvas.copied.length, 2);
});

test("no selection, inactive or hidden canvas and focus outside the surface leave native copy untouched", () => {
    const canvas = fixture();
    canvas.select(undefined);
    assert.deepEqual(canvas.key(), untouched);
    canvas.select("opaque:selected");
    canvas.setActive(false);
    assert.deepEqual(canvas.key(), untouched);
    canvas.setActive(true);
    canvas.document.hidden = true;
    assert.deepEqual(canvas.key(), untouched);
    canvas.document.hidden = false;
    canvas.document.activeElement = new Target();
    assert.deepEqual(canvas.key(), untouched);
    assert.deepEqual(canvas.copied, []);
});

test("inputs, search, native editors, prefab editors and selected text retain ordinary copying", () => {
    const canvas = fixture();
    for (const selector of ["input", "textarea", "select", '[contenteditable]:not([contenteditable="false"])',
        '[role="textbox"]', '[data-canvas-editor]']) {
        const editor = new Target(selector, canvas.surface);
        const nested = new Target("", editor);
        canvas.document.activeElement = editor;
        assert.deepEqual(canvas.key({}, editor), untouched);
        assert.deepEqual(canvas.key({}, nested), untouched);
    }
    canvas.document.activeElement = canvas.surface;
    canvas.selection.isCollapsed = false;
    assert.deepEqual(canvas.key(), untouched);
    assert.deepEqual(canvas.copied, []);
});

test("already handled copy stays handled without calling the adapter", () => {
    const canvas = fixture();
    const event = new Event("keydown", { cancelable: true });
    Object.assign(event, { key: "c", metaKey: true });
    event.preventDefault();
    canvas.surface.dispatchEvent(event);
    assert.deepEqual(canvas.copied, []);
});

test("clipboard rejection and synchronous adapter failure reach existing error feedback", async () => {
    for (const copy of [() => Promise.reject(new Error("Clipboard denied")), () => { throw new Error("Clipboard denied"); }]) {
        const canvas = fixture(copy);
        assert.deepEqual(canvas.key(), { prevented: true, stopped: true });
        await Promise.resolve();
        assert.equal(canvas.errors[0]?.message, "Clipboard denied");
    }
});
