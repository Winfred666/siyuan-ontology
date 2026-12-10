import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./setup.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.React, jsxFactory: "createView",
} });
const code = outputText.replace(/import .* from "siyuan";/, "const { Dialog, showMessage, openTab } = globalThis.setupTest;")
    .replace(/import .* from "react-dom\/client";/, "const { createRoot } = globalThis.setupTest;")
    .replace(/import .* from "\.\/setup-view";/, 'const SetupView = "SetupView"; const createView = (_, props) => props;');

test("incomplete Setup reopens, Finish persists, Settings always reopens and unload tears down", async t => {
    const dialogs = [], roots = [], saved = [], opened = [];
    const oldDocument = globalThis.document;
    globalThis.document = { createElement() { return { remove() {} }; } };
    globalThis.setupTest = {
        Dialog: class {
            element = { querySelector() { return { append() {} }; } };
            constructor(options) { this.options = options; dialogs.push(this); }
            destroy() { this.options.destroyCallback(); }
        },
        showMessage() {},
        openTab(options) { opened.push(options); },
        createRoot() { const root = { render(props) { this.props = props; }, unmount() { this.unmounted = true; } }; roots.push(root); return root; },
    };
    t.after(() => { globalThis.document = oldDocument; delete globalThis.setupTest; });
    const { createSetup } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
    const plugin = { app: {}, setting: { addItem() {} }, loadData: async () => null, saveData: async (key, state) => { saved.push({ key, state }); } };
    const setup = createSetup(plugin);
    await Promise.all([setup.firstRun(), setup.firstRun(), setup.open()]);
    assert.equal(dialogs.length, 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(saved, []);
    dialogs[0].destroy();
    assert.ok(roots[0].unmounted);
    assert.ok(roots[0].props.signal.aborted);
    await setup.firstRun();
    assert.equal(dialogs.length, 2);
    await setup.open();
    assert.equal(dialogs.length, 2);
    await roots[1].props.save({ complete: true });
    assert.deepEqual(saved.at(-1).state, { complete: true });
    roots[1].props.openStarter("native-index");
    assert.deepEqual(opened, [{ app: plugin.app, doc: { id: "native-index" } }]);
    setup.dispose();
    assert.ok(roots[1].unmounted);
    assert.ok(roots[1].props.signal.aborted);
    await setup.open();
    assert.equal(dialogs.length, 2);
    const restored = createSetup({ ...plugin, loadData: async () => saved.at(-1).state });
    await restored.firstRun();
    assert.equal(dialogs.length, 2);
    restored.dispose();
    let resolveLoad;
    const pending = createSetup({ ...plugin, loadData: () => new Promise(resolve => { resolveLoad = resolve; }) });
    const open = pending.firstRun();
    pending.dispose();
    resolveLoad(null);
    await open;
    assert.equal(dialogs.length, 2);
});
