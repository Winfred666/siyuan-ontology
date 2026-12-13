import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { renderToStaticMarkup } from "react-dom/server";
import { frontendModule } from "../../frontend_prefabs/test-modules.mjs";

const hooks = registerHooks({ resolve(name, context, next) {
    return next(name === "siyuan" ? "data:text/javascript,export function showMessage(){}" : name, context);
} });
const prefabs = frontendModule("../frontend/siyuan/prefabs.ts");
hooks.deregister();
const { prefabModules, registerNativePrefabs } = await import(prefabs);
const { createPrefabLoader } = await import(frontendModule("../frontend/siyuan/prefab-module.ts"));
const { getPrefabLibraries } = await import(frontendModule("../frontend_core/fcomponent/prefab-library.tsx"));
const { openuiIconView } = await import(frontendModule("../frontend_core/fcomponent/openui-library.tsx"));

test("split prefabs share a schema without registering it or replacing built-ins", async t => {
    const compiled = {
        "Metric.schema.cjs": `const { z } = require("zod/v4");
            exports.props = z.object({ label: z.string() });`,
        "Metric.cjs": `exports.compact = true;
            exports.default = require("@openuidev/lang-core").defineComponent({
                name: "Metric", props: require("./Metric.schema").props, description: "",
                component: ({ props }) => props.label
            });`,
        "RecordMetric.cjs": `exports.default = require("@openuidev/react-lang").defineAction({
            name: "RecordMetric", params: require("./Metric.schema.ts").props, description: ""
        });`,
        "Alias.cjs": 'exports.default = { ...require("./Metric").default, name: "sTaCk" };',
    };
    const files = ["Metric.schema.ts", "Metric.tsx", "RecordMetric.ts", "Alias.tsx"].map(source =>
        ({ source, compiled: source.replace(/\.tsx?$/, ".cjs") }));
    t.mock.method(globalThis, "fetch", () => Response.json({ files, compiled }));
    await registerNativePrefabs({ name: "ontology" }, () => false);

    const { library, compactLibrary } = getPrefabLibraries();
    assert.deepEqual(Object.keys(prefabModules), ["Metric.tsx", "RecordMetric.ts"]);
    assert.equal(library.components.Metric.props, library.actions.RecordMetric.params);
    assert.equal(library.components.Text, openuiLibrary.components.Text);
    assert.equal(library.components.Stack, openuiLibrary.components.Stack);
    assert.deepEqual(Object.keys(compactLibrary.components), ["Stack", "Metric"]);
    const source = 'root = Stack([Text("text", "Full only"), Metric("Compact")])';
    const html = renderToStaticMarkup(openuiIconView({ prefab: { type: "openui", source } }, {}));
    assert.match(html, />Compact</);
    assert.doesNotMatch(html, /Full only/);
});

test("prefabs cannot import the official OpenUI library", () => {
    const load = createPrefabLoader({ "Bad.cjs": 'require("@openuidev/react-ui/genui-lib");' });
    assert.throws(() => load("Bad.cjs"), /Unsupported prefab dependency: @openuidev\/react-ui\/genui-lib/);
});
