import ts from "typescript";
import { lintPrefabSource } from "./prefab-validation";

export function compilePrefab(fileName: string, source: string): string {
    const errors = lintPrefabSource(fileName, source);
    if (errors.length) throw new Error(errors.join("\n"));
    if (fileName.endsWith(".css")) return source;
    const result = ts.transpileModule(source, { fileName, reportDiagnostics: true, compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.NodeNext, jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true, isolatedModules: true,
    } });
    const diagnostics = result.diagnostics?.filter(item => item.category === ts.DiagnosticCategory.Error) ?? [];
    if (diagnostics.length) throw new Error(diagnostics.map(item => `${fileName}: ${ts.flattenDiagnosticMessageText(item.messageText, "\n")}`).join("\n"));
    return result.outputText;
}
