import ts from "typescript";
import { lintPrefabSource } from "./prefab-validation";

export interface PrefabTooling {
    shared: Record<string, string>;
    styles: Record<string, string>;
    vendorCode: string;
    vendors: string[];
}

const externals = ["react", "react/jsx-runtime", "@openuidev/react-lang", "zod", "zod/v4"];
const aliases = ["runtime-host", "openui-environment", "document-icon"];

function transpile(fileName: string, source: string) {
    const result = ts.transpileModule(source, { fileName, reportDiagnostics: true, compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true, isolatedModules: true,
    } });
    const errors = result.diagnostics?.filter(item => item.category === ts.DiagnosticCategory.Error) ?? [];
    if (errors.length) throw new Error(errors.map(item => `${fileName}: ${ts.flattenDiagnosticMessageText(item.messageText, "\n")}`).join("\n"));
    const tree = ts.createSourceFile(fileName, result.outputText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const checkAwait = (node: ts.Node, inFunction: boolean) => {
        if (!inFunction && (ts.isAwaitExpression(node) || ts.isForOfStatement(node) && node.awaitModifier)) {
            throw new Error(`${fileName}: Top-level await is not supported in CommonJS prefabs.`);
        }
        ts.forEachChild(node, child => checkAwait(child, inFunction || ts.isFunctionLike(node)));
    };
    checkAwait(tree, false);
    return result.outputText;
}

function normalize(path: string) {
    const parts: string[] = [];
    for (const part of path.split("/")) {
        if (part === "..") parts.pop();
        else if (part !== "." && part !== "") parts.push(part);
    }
    return parts.join("/");
}

export function createPrefabCompiler(tooling: PrefabTooling) {
    return (sources: Record<string, string>): Record<string, string> => {
        const errors = Object.entries(sources).flatMap(([file, source]) => lintPrefabSource(file, source));
        if (errors.length) throw new Error(errors.join("\n"));
        const artifactNames = Object.keys(sources).filter(file => /^[A-Z]/.test(file)).map(file => file.replace(/\.tsx?$/, ".cjs"));
        if (new Set(artifactNames).size !== artifactNames.length) throw new Error("Prefab TS/TSX entry names must be unique.");
        const modules: Record<string, string> = {};
        const allSources = { ...tooling.shared, ...Object.fromEntries(Object.entries(sources).map(([file, source]) => [`src/frontend_prefabs/${file}`, source])) };
        for (const [file, source] of Object.entries(sources)) modules[`src/frontend_prefabs/${file}`] = transpile(file, source);
        return Object.fromEntries(Object.keys(sources).filter(file => /^[A-Z]/.test(file)).map(file => {
            const factories = new Map<string, string>();
            const css = new Map<string, string>();
            let usesVendors = false;
            const visit = (id: string) => {
                if (factories.has(id)) return;
                const code = modules[id] ?? transpile(id, allSources[id]);
                factories.set(id, "");
                const dependencies: Record<string, string> = {};
                const tree = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
                const scan = (node: ts.Node) => {
                    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
                        const argument = node.arguments[0];
                        if (!argument || !ts.isStringLiteralLike(argument)) throw new Error(`${id}: Static module specifiers are required.`);
                        const name = argument.text;
                        if (externals.includes(name)) dependencies[name] = name;
                        else if (tooling.vendors.includes(name)) { dependencies[name] = `vendor:${name}`; usesVendors = true; }
                        else {
                            const path = normalize(name.startsWith(".") ? `${id.slice(0, id.lastIndexOf("/"))}/${name}`
                                : name.replace(/^@\//, "src/"));
                            const alias = aliases.find(alias => path.replace(/\.tsx?$/, "") === `src/frontend_core/fcomponent/${alias}`);
                            if (alias) dependencies[name] = `./${alias}`;
                            else if (Object.prototype.hasOwnProperty.call(tooling.styles, path)) {
                                css.set(path, tooling.styles[path]); dependencies[name] = "style:";
                            } else {
                                const target = [path, `${path}.ts`, `${path}.tsx`].find(candidate => Object.prototype.hasOwnProperty.call(allSources, candidate));
                                if (!target) throw new Error(`${id}: Cannot resolve prefab dependency "${name}".`);
                                dependencies[name] = target; visit(target);
                            }
                        }
                    }
                    ts.forEachChild(node, scan);
                };
                scan(tree);
                factories.set(id, `function(require,module,exports){const resolve=${JSON.stringify(dependencies)};const outer=require;require=name=>outer(resolve[name]);\n${code}\n}`);
            };
            const entry = `src/frontend_prefabs/${file}`;
            visit(entry);
            const code = `(function(external,module){
const vendor={exports:{}};
(function(require,module,exports){${usesVendors ? tooling.vendorCode : ""}\n})(external,vendor,vendor.exports);
const factories={${[...factories].map(([id, factory]) => `${JSON.stringify(id)}:${factory}`).join(",\n")}};
const cache={};
function require(id){
if(id==="style:")return {};
if(id.startsWith("vendor:"))return vendor.exports[id.slice(7)];
if(!Object.prototype.hasOwnProperty.call(factories,id))return external(id);
if(cache[id])return cache[id].exports;
const next=cache[id]={exports:{}};factories[id](require,next,next.exports);return next.exports;
}
module.exports=require(${JSON.stringify(entry)});
module.exports.css=[module.exports.css,${JSON.stringify([...css.values()].join("\n"))}].filter(value=>typeof value==="string"&&value).join("\\n");
})(require,module);`;
            return [file.replace(/\.tsx?$/, ".cjs"), code];
        }));
    };
}
