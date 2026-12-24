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

function fixture(t, failures = 0) {
    const workers = [], terminated = [], renders = [], intercept = [];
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
                renders.push([this.number, data.fs.index]);
                if (intercept.length) return intercept.shift()(this);
                this.onmessage({ data: data.fs.index === "invalid"
                    ? { type: "error", id, error: "syntax" } : { type: "result", id, data: data.fs.index } });
            }
        }
        terminate() { terminated.push(this.number); }
    };
    t.after(() => { globalThis.Worker = previous; });
    const controller = new AbortController();
    return { workers, terminated, renders, intercept, controller, render: createD2Renderer(controller.signal) };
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

test("in-flight diagrams retry together and a late error cannot evict their replacement", async t => {
    const { workers, terminated, renders, intercept, controller, render } = fixture(t);
    assert.equal(await render("normal"), "normal");
    intercept.push(() => {}, worker => worker.onerror(new Error("worker failed")));
    assert.deepEqual(await Promise.all([render("one"), render("two")]), ["one", "two"]);
    workers[0].onerror(new Error("late error"));
    await assert.rejects(render("invalid"), /syntax/);
    assert.equal(await render("later"), "later");
    assert.deepEqual(renders, [
        [1, "normal"], [1, "one"], [1, "two"], [2, "one"], [2, "two"], [2, "invalid"], [2, "later"],
    ]);
    assert.deepEqual(terminated, [1]);
    controller.abort();
    await assert.rejects(render("unloaded"), { name: "AbortError" });
    assert.deepEqual(terminated, [1, 2]);
});

test("a worker-wide error on the retry surfaces and the next render starts fresh", async t => {
    const { workers, terminated, renders, intercept, controller, render } = fixture(t);
    const fail = worker => worker.onmessage({ data: { type: "error", error: "failed " + worker.number } });
    intercept.push(fail, fail);
    await assert.rejects(render("first"), /failed 2/);
    assert.deepEqual(renders, [[1, "first"], [2, "first"]]);
    assert.deepEqual(terminated, [1, 2]);
    assert.equal(await render("later"), "later");
    assert.equal(workers.length, 3);
    controller.abort();
});

test("unload with a render pending terminates the worker without restarting", async t => {
    const { workers, terminated, intercept, controller, render } = fixture(t);
    intercept.push(() => controller.abort());
    await assert.rejects(render("pending"), /disposed|aborted/);
    await assert.rejects(render("later"), { name: "AbortError" });
    assert.equal(workers.length, 1);
    assert.deepEqual(terminated, [1]);
});
