import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./d2-block.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX,
} });
const browser = new URL("./index.js", import.meta.resolve("@d2lang/d2/worker"));
const code = `const d2Url = ${JSON.stringify(browser)};\n` + outputText.replace(/^import .*;$/gm, "");
const { createD2Renderer } = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));

function fixture(t, failures) {
    const workers = [], terminated = [];
    const previous = globalThis.Worker;
    globalThis.Worker = class {
        number = workers.push(this);
        postMessage({ type, id, data }) {
            if (type === "init") {
                this.onmessage({ data: this.number <= failures
                    ? { type: "error", error: "startup " + this.number } : { type: "ready" } });
            } else if (type === "version") {
                this.onmessage({ data: { type: "result", id, data: "test" } });
            } else {
                assert.equal(type, "renderSVG");
                this.onmessage({ data: data.fs.index === "invalid"
                    ? { type: "error", id, error: "syntax" } : { type: "result", id, data: data.fs.index } });
            }
        }
        terminate() { terminated.push(this.number); }
    };
    t.after(() => { globalThis.Worker = previous; });
    const controller = new AbortController();
    return { workers, terminated, controller, render: createD2Renderer(controller.signal) };
}

test("concurrent diagrams share one startup retry and syntax errors keep the worker", async t => {
    const { workers, terminated, controller, render } = fixture(t, 1);
    assert.equal(workers.length, 0);
    assert.deepEqual(await Promise.all([render("first"), render("second")]), ["first", "second"]);
    await assert.rejects(render("invalid"), /syntax/);
    assert.equal(await render("later"), "later");
    assert.equal(workers.length, 2);
    assert.deepEqual(terminated, [1]);
    controller.abort();
    await assert.rejects(render("unloaded"), { name: "AbortError" });
    assert.deepEqual(terminated, [1, 2]);
});

test("a second startup failure surfaces and the next diagram starts fresh", async t => {
    const { workers, terminated, controller, render } = fixture(t, 2);
    await assert.rejects(render("first"), /startup 2/);
    assert.deepEqual(terminated, [1, 2]);
    assert.equal(await render("later"), "later");
    assert.equal(workers.length, 3);
    controller.abort();
});
