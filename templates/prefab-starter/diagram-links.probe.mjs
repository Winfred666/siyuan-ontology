import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";

const note = process.env.DIAGRAM_TEST_BLOCK_URL;
const web = "https://example.com/a%2Fb?x=a%20b&y=%26%3D#part";
const app = "agentero://task/view?path=%2Fcad%2Fpart&name=A+B";
const code = `classes: {
  app: {style.fill: "#efefef"}
  task: {link: "${app}"}
}
cad: FreeCAD {
  class: app
  link: ${note}
  tooltip: Model
}
web: Website {class: app; link: "${web}"}
outer: Project {
  link: ${note}
  part: Part
  inner: Task {
    class: task
    child: Sketch
  }
}
plain: Plain`;

export default async function diagramLinks({ page, url }) {
    assert.ok(note, "Set DIAGRAM_TEST_BLOCK_URL to a disposable block URL");
    assert.equal(new URL(note).protocol, "siyuan:");
    const bundle = await build({
        bundle: true, write: false, jsx: "automatic",
        stdin: { resolveDir: import.meta.dirname, loader: "jsx", contents: `
            import { createRoot } from "react-dom/client";
            import { createLibrary, Renderer } from "@openuidev/react-lang";
            import { Diagram } from "./Diagram";
            const library = createLibrary({ components: [Diagram], root: "Diagram" });
            window.actions = [];
            createRoot(document.body).render(<Renderer library={library}
                response={${JSON.stringify("root = Diagram(" + JSON.stringify(code) + ")")}}
                onAction={({ type, params }) => window.actions.push([type, params.url])} />);
        ` },
    });
    const fixture = new URL("/diagram-links-test", url).href;
    await page.route(fixture, route => route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }));
    await page.goto(fixture);
    await page.addStyleTag({ content: await readFile(new URL("Diagram.css", import.meta.url), "utf8") });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const svg = page.locator(".prefab-diagram svg[data-d2-version]");
    await svg.waitFor();
    assert.equal(await svg.locator("a[href], a[xlink\\:href]").count(), 0);
    assert.equal(await svg.locator("a title").first().textContent(), "Model");

    const bounds = await svg.getByText("Website", { exact: true }).boundingBox();
    const y = bounds.y + bounds.height / 2;
    await page.mouse.move(bounds.x + 1, y);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width - 1, y, { steps: 8 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.getSelection().toString()), "Website");
    assert.deepEqual(await page.evaluate(() => window.actions), []);

    for (const [label, url] of [["FreeCAD", note], ["Website", web], ["Project", note],
        ["Part", note], ["Task", app], ["Sketch", app], ["Plain", null]]) {
        const text = svg.getByText(label, { exact: true });
        const box = text.locator("..").locator(".shape rect");
        const hits = [box, text];
        if (url) hits.push(text.locator("../..").locator(".appendix-icon"));
        for (const hit of hits) {
            if (url) assert.equal(await hit.evaluate(node => getComputedStyle(node).cursor), "pointer");
            await hit.click(hit === box ? { position: { x: 8, y: 8 } } : {});
            assert.deepEqual(await page.evaluate(() => window.actions.splice(0)), url ? [["open_url", url]] : [], label);
        }
    }
}

export async function checkInlineFreeCAD(page, blockUrl) {
    const id = new URL(blockUrl).pathname.slice(1);
    const target = page.locator(`.protyle-wysiwyg [data-node-id="${id}"]:visible`);
    const windows = page.context().pages().length;
    assert.equal(await target.count(), 0);
    await page.locator(".ontology-openui-inline:visible .prefab-diagram").getByText("FreeCAD", { exact: true }).click();
    await target.waitFor();
    assert.equal(page.context().pages().length, windows);
}
