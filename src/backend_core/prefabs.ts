import * as openui from "@openuidev/lang-core";
import * as zod from "zod/v4";
import { PrefabBackExternal } from "../contracts/prefab-bundle";

const externals = { "@openuidev/lang-core": openui, zod, "zod/v4": zod };
const requireExternal = (name: string) => externals[PrefabBackExternal.parse(name)];

export function extendPrefabs(official: Required<openui.Library>, source: string, refinementFetch: unknown) {
    const module = { exports: {} as Record<string, openui.DefinedComponent | openui.DefinedAction> };
    const evaluate = new Function("module", "exports", "require", "fetch", source);
    evaluate(module, module.exports, requireExternal, refinementFetch);

    const definitions = Object.values(module.exports);
    if (!definitions.length) throw new Error("Expected OpenUI component or action exports.");
    const add: openui.DefinedComponent[] = [], override: openui.DefinedComponent[] = [];
    const actions: openui.DefinedAction[] = [];
    for (const definition of definitions) {
        if (typeof definition?.name !== "string" || !definition.name.trim()) throw new Error("Missing OpenUI name.");
        if ("props" in definition && definition.props instanceof zod.ZodObject && Object.is(definition.ref, definition.props)) {
            (Object.hasOwn(official.components, definition.name) ? override : add).push(definition);
        } else if ("params" in definition && definition.params instanceof zod.ZodObject && definition.ref instanceof zod.ZodObject) {
            actions.push(definition);
        } else throw new Error(`Invalid OpenUI export: ${definition.name}`);
    }
    const library = official.extend({ components: { add, override }, actions: { add: actions } });
    library.toJSONSchema();
    return library;
}
