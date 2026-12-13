import { action, createLibrary, defineAction, defineComponent, markReactive,
    type DefinedAction, type DefinedComponent, type Library } from "@openuidev/lang-core";
import ts from "typescript";
import * as zod from "zod/v4";
import type { PrefabDevelopment } from "../../backend_core/prefabs";
import type { createRefinementFetch } from "./refinement-fetch";

const lang = { action, createLibrary, defineAction, defineComponent,
    reactive(schema: object) { markReactive(schema); return schema; } };

function isRenderer(node: ts.Node) {
    return (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isMethodDeclaration(node))
        && node.name.getText() === "component" && ts.isObjectLiteralExpression(node.parent)
        && node.parent.properties.some(field => field.name?.getText() === "props");
}

function exportKey(node: ts.Node) {
    return ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "exports"
        ? node.getText() : undefined;
}

function declaredExportKey(expression: ts.Expression) {
    if (ts.isBinaryExpression(expression)) return exportKey(expression.left);
    if (!ts.isCallExpression(expression) || expression.expression.getText() !== "Object.defineProperty") return;
    const [target, name] = expression.arguments;
    if (target?.getText() === "exports" && name && ts.isStringLiteral(name)) return `exports.${name.text}`;
}

/** Keep only declarations reached from the library or accepted module export, never renderer imports or startup effects. */
function schemaCode(source: string, root: string) {
    const tree = ts.createSourceFile("library.js", source, ts.ScriptTarget.Latest, true);
    const declarations = new Map<string, ts.Statement>();
    for (const statement of tree.statements) {
        if (ts.isVariableStatement(statement)) {
            for (const item of statement.declarationList.declarations) declarations.set(item.name.getText(), statement);
        } else if (ts.isFunctionDeclaration(statement) && statement.name) {
            declarations.set(statement.name.text, statement);
        } else if (ts.isExpressionStatement(statement)) {
            const key = declaredExportKey(statement.expression);
            if (key) declarations.set(key, statement);
        }
    }
    const used = new Set<ts.Statement>();
    function include(name: string) {
        const declaration = declarations.get(name);
        if (!declaration || used.has(declaration)) return;
        used.add(declaration);
        ts.forEachChild(declaration, visit);
    }
    function visit(node: ts.Node) {
        if (isRenderer(node)) return;
        const key = exportKey(node);
        if (key) return include(key);
        if (ts.isIdentifier(node)) {
            const parent = node.parent;
            if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) && parent.name === node) return;
            include(node.text);
        } else ts.forEachChild(node, visit);
    }
    include(root);
    if (!used.size) throw new Error(`Missing OpenUI schema export: ${root}`);
    const printer = ts.createPrinter({ removeComments: true }, {
        substituteNode: (_, node) => isRenderer(node) ? ts.factory.createPropertyAssignment("component", ts.factory.createVoidZero()) : node,
    });
    return printer.printFile(ts.factory.updateSourceFile(tree, tree.statements.filter(statement => used.has(statement))));
}

function officialLibrary(source: string) {
    const bindings = { ...lang, z: zod.z };
    const code = schemaCode(source, "openuiLibrary");
    return new Function(...Object.keys(bindings), `"use strict";\n${code}\nreturn openuiLibrary;`)(...Object.values(bindings)) as Required<Library>;
}

function prefabDefinitions(prefabs: PrefabDevelopment, fetch: ReturnType<typeof createRefinementFetch>) {
    const compiled = prefabs.artifacts();
    const cache = new Map<string, unknown>();
    function load(file: string, key: string) {
        const id = file + ":" + key;
        if (cache.has(id)) return cache.get(id);
        const source = compiled[file];
        if (!source) throw new Error(`Missing prefab schema module: ${file}`);
        const exports: Record<string, unknown> = {};
        const code = schemaCode(source, "exports." + key);
        new Function("exports", "require", "fetch", "siyuan", "globalThis", `"use strict";\n${code}`)(exports, dependency, fetch);
        cache.set(id, exports[key]);
        return exports[key];
    }
    function dependency(name: string) {
        if (name === "@openuidev/react-lang") return lang;
        if (name === "zod" || name === "zod/v4") return zod;
        if (!name.startsWith("./")) throw new Error(`Unsupported prefab schema dependency: ${name}`);
        const file = name.slice(2).replace(/\.tsx?$/, "") + ".cjs";
        return new Proxy({ __esModule: true }, { get: (_, key: string) => key === "__esModule" || load(file, key) });
    }
    return prefabs.files().filter(file => /^[A-Z].*\.tsx?$/.test(file.source))
        .map(file => load(file.compiled, "default") as DefinedComponent | DefinedAction);
}

export function createValidationLibrary(prefabs: PrefabDevelopment, source: string, fetch: ReturnType<typeof createRefinementFetch>) {
    let official: Required<Library> | undefined;
    let active: { compiled: Record<string, string>; library: Library } | undefined;
    return () => {
        const compiled = prefabs.artifacts();
        if (active?.compiled === compiled) return active.library;
        official ??= officialLibrary(source);
        const names = new Set(Object.keys(official.components).map(name => name.toLowerCase()));
        const definitions = prefabDefinitions(prefabs, fetch).filter(entry => !names.has(entry.name.toLowerCase()));
        const library = official.extend({
            components: { add: definitions.filter(entry => "component" in entry) },
            actions: { add: definitions.filter(entry => "params" in entry) },
        });
        active = { compiled, library };
        return library;
    };
}
