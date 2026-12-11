import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./canvas-dock.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
});
const { registerCanvasDock } = await import(`data:text/javascript;base64,${Buffer.from(outputText.replace(
    'import { createRoot } from "react-dom/client";', 'const createRoot = container => globalThis.createDockTestRoot(container);',
)).toString("base64")}`);

test("native dock owns placement and lifecycle while reusing the canvas renderer", t => {
    const roots = [], observers = [], renders = [];
    const previousObserver = globalThis.ResizeObserver;
    globalThis.createDockTestRoot = container => {
        const root = { container, unmounts: 0, unmount() { this.unmounts++; } };
        roots.push(root);
        return root;
    };
    globalThis.ResizeObserver = class {
        constructor(callback) { this.callback = callback; observers.push(this); }
        observe(element) { this.element = element; }
        disconnect() { this.disconnected = true; }
    };
    t.after(() => {
        if (previousObserver === undefined) delete globalThis.ResizeObserver;
        else globalThis.ResizeObserver = previousObserver;
        delete globalThis.createDockTestRoot;
    });
    const document = { createElement: () => ({
        children: [], clientWidth: 320, clientHeight: 400, visible: true,
        append(child) { this.children.push(child); },
        checkVisibility() { return this.visible; },
    }) };
    const element = { ownerDocument: document, children: [],
        append(child) { this.children.push(child); }, replaceChildren() { this.children = []; },
    };
    let options;
    const dock = registerCanvasDock({ addDock(value) { options = value; } },
        (root, visible, container) => renders.push({ root, visible, container }));
    assert.equal(options.type, "ontology_canvas_dock");
    assert.deepEqual(options.config, { position: "LeftBottom", size: { width: 320, height: 0 },
        icon: "iconGraph", title: "Ontology Canvas", show: true });
    const model = { element };
    options.init.call(model);
    assert.equal(renders.at(-1).visible, true);
    assert.match(element.children[0].innerHTML, /data-type="min"/);
    const container = roots[0].container;
    assert.equal(renders.at(-1).container, container);
    container.clientHeight = 0;
    observers[0].callback();
    assert.equal(renders.at(-1).visible, false);
    container.clientHeight = 500;
    options.resize.call(model);
    assert.equal(renders.at(-1).visible, true);
    container.visible = false;
    options.update.call(model);
    assert.equal(renders.at(-1).visible, false);
    options.init.call(model);
    assert.equal(roots[0].unmounts, 1);
    assert.equal(observers[0].disconnected, true);
    assert.equal(element.children.length, 1);
    options.destroy.call(model);
    options.destroy.call(model);
    assert.equal(roots[1].unmounts, 1);
    assert.equal(observers[1].disconnected, true);
    options.init.call(model);
    dock.dispose();
    assert.equal(roots[2].unmounts, 1);
    assert.equal(observers[2].disconnected, true);
    assert.equal(element.children.length, 0);
    const rendered = renders.length;
    observers[2].callback();
    options.init.call(model);
    options.update.call(model);
    options.destroy.call(model);
    assert.equal(renders.length, rendered);
    assert.equal(roots.length, 3);
});
