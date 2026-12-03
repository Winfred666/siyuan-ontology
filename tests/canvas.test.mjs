import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ configFile: false, envDir: false, server: { middlewareMode: true, watch: null, ws: false } });
const { parseCanvas } = await server.ssrLoadModule("/src/contracts/document.ts");
const { canvasPath } = await server.ssrLoadModule("/src/front_adapter/siyuan/canvas-path.ts");
const { projectCanvas, snapshotCanvas } = await server.ssrLoadModule("/src/front/fgeneral/flow.ts");
const { readCanvas, writeCanvas, CanvasFileMissing } = await server.ssrLoadModule("/src/front_adapter/siyuan/file-api.ts");
const { canvasLinks } = await server.ssrLoadModule("/src/front_adapter/siyuan/canvas-links.ts");
const fixture = {
    custom: { keep: true },
    nodes: [
        { id: "g", type: "group", x: -100, y: -100, width: 600, height: 600, label: "Group", background: "assets/background.png" },
        { id: "a", type: "text", x: 20, y: 40, width: 280, height: 160, text: "# Hello", color: "1", custom: { keep: "node" } },
        { id: "b", type: "file", x: 340, y: 40, width: 100, height: 100, file: "assets/demo.pdf", subpath: "#page=1" },
        { id: "c", type: "link", x: 340, y: 200, width: 100, height: 100, url: "https://example.org" },
    ],
    edges: [{ id: "e", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left", fromEnd: "arrow", toEnd: "none", color: "6", label: "related", custom: "keep" }],
};
try {
    await test("JSON Canvas round-trip preserves node kinds, z-order, edge attributes and extensions", () => {
        const document = parseCanvas(structuredClone(fixture));
        const { nodes, edges } = projectCanvas(document);
        assert.deepEqual(snapshotCanvas(document, nodes), fixture);
        assert.equal(edges[0].sourceHandle, "source-right");
        assert.equal(edges[0].targetHandle, "target-left");
        assert.equal(edges[0].label, "related");
        assert.equal(edges[0].markerEnd, undefined);
        assert.ok(edges[0].markerStart);
        nodes[1].position = { x: 60.1, y: -20.4 };
        nodes[1].width = 320;
        nodes[1].data.record = { ...nodes[1].data.record, text: "Edited" };
        const saved = snapshotCanvas(document, nodes);
        assert.deepEqual(saved.nodes[1], { ...fixture.nodes[1], x: 60, y: -20, width: 320, text: "Edited" });
        assert.deepEqual(saved.edges, fixture.edges);
        assert.deepEqual(parseCanvas({}), { nodes: [], edges: [] });
    });
    await test("invalid files and non-workspace paths cannot become editable empty canvases", () => {
        for (const value of [null, [], { nodes: null }, { nodes: {} }, { nodes: [fixture.nodes[1], fixture.nodes[1]] }, { nodes: [{ ...fixture.nodes[1], text: null }] }, { nodes: [{ ...fixture.nodes[1], x: Infinity }] }, { edges: fixture.edges }]) {
            assert.throws(() => parseCanvas(value));
        }
        assert.equal(canvasPath(" /data/storage/test.canvas "), "/data/storage/test.canvas");
        for (const path of ["/data/../test.canvas", "/etc/test.canvas", "/data/test.json", "/data/test\\name.canvas", "/data//test.canvas"]) assert.throws(() => canvasPath(path));
    });
    await test("SiYuan getFile/putFile round-trip uses raw JSON and multipart with the current app id", async () => {
        const originalFetch = globalThis.fetch, originalWindow = globalThis.window;
        let stored = structuredClone(fixture);
        const calls = [];
        globalThis.window = { siyuan: { ws: { app: { appId: "canvas-test" } } } };
        globalThis.fetch = async (url, options) => {
            calls.push(url);
            assert.equal(options.method, "POST");
            if (url === "/api/file/getFile") {
                assert.deepEqual(JSON.parse(options.body), { path: "/data/storage/test.canvas" });
                return Response.json(stored);
            }
            assert.equal(url, "/api/file/putFile");
            assert.equal(options.body.get("path"), "/data/storage/test.canvas");
            assert.equal(options.body.get("app"), "canvas-test");
            assert.equal(options.body.get("isDir"), "false");
            assert.equal(options.headers, undefined, "fetch must supply the multipart boundary");
            stored = JSON.parse(await options.body.get("file").text());
            return Response.json({ code: 0, data: null });
        };
        try {
            const document = await readCanvas("/data/storage/test.canvas");
            const { nodes } = projectCanvas(document);
            nodes[1].position = { x: 80, y: 100 };
            await writeCanvas("/data/storage/test.canvas", snapshotCanvas(document, nodes));
            assert.equal((await readCanvas("/data/storage/test.canvas")).nodes[1].x, 80);
            assert.deepEqual(stored.edges, fixture.edges);
            assert.deepEqual(calls, ["/api/file/getFile", "/api/file/putFile", "/api/file/getFile"]);
            globalThis.fetch = async () => new Response("missing", { status: 404 });
            await assert.rejects(readCanvas("/data/storage/test.canvas"), CanvasFileMissing);
            globalThis.fetch = async () => Response.json({ code: 404, msg: "File not found", data: null }, { status: 202 });
            await assert.rejects(readCanvas("/data/storage/test.canvas"), CanvasFileMissing);
            globalThis.fetch = async () => Response.json({ code: -1, msg: "Permission denied" });
            await assert.rejects(readCanvas("/data/storage/test.canvas"), /Permission denied/);
            await assert.rejects(writeCanvas("/data/storage/test.canvas", document), /Permission denied/);
            globalThis.fetch = async () => new Response("invalid JSON");
            await assert.rejects(readCanvas("/data/storage/test.canvas"));
        } finally { globalThis.fetch = originalFetch; globalThis.window = originalWindow; }
    });
    await test("link presentation and opening stay inside the native adapter", () => {
        const originalWindow = globalThis.window;
        const opened = [];
        globalThis.window = { open: (...args) => { opened.push(args); } };
        try {
            for (const url of ["https://example.org", "siyuan://blocks/20261203120000-example"]) {
                const node = { ...fixture.nodes[3], url };
                assert.deepEqual(canvasLinks.presentLink(node), { label: url, canOpen: true });
                canvasLinks.openLink(node);
                assert.deepEqual(opened.at(-1), [url, "_blank", "noopener,noreferrer"]);
            }
            const blocked = { ...fixture.nodes[3], url: "javascript:alert(1)" };
            assert.equal(canvasLinks.presentLink(blocked).canOpen, false);
            canvasLinks.openLink(blocked);
            assert.equal(opened.length, 2);
        } finally { globalThis.window = originalWindow; }
    });
} finally { await server.close(); }
