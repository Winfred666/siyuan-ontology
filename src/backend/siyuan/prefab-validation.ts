import ts from "typescript";

const hostImports = String.raw`(?:react(?:/jsx-runtime)?|react-dom(?:/client)?|@openuidev/react-lang|zod(?:/v4)?|(?:(?:\.\./|@/|src/)frontend_core/fcomponent/|\./)(?:runtime-host|openui-environment|document-icon))`;
const relativeImports = String.raw`\./[\w-][\w.-]*(?:\.(?:ts|tsx|css))?`;
export const prefabImports = String.raw`(?:${hostImports}|${relativeImports}|https://esm\.sh/.+|(?:\.\./|@/|src/)contracts/.+)`;
const allowed = new RegExp(`^(?:${hostImports}|${relativeImports})$`);

export function lintPrefabSource(file: string, source: string): string[] {
    const errors: string[] = [];
    if (!/^[\w-][\w.-]*\.(?:tsx?|css)$/.test(file) || file.endsWith(".d.ts")) errors.push(`${file}: Runtime prefab entries must be flat TS/TSX/CSS files.`);
    if (file.endsWith(".css")) return errors;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    function visit(node: ts.Node) {
        const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
            : ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) ? node.moduleReference.expression
            : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                || ts.isIdentifier(node.expression) && node.expression.text === "require") ? node.arguments[0] : undefined;
        const typeOnly = ts.isImportDeclaration(node) && node.importClause?.isTypeOnly || ts.isExportDeclaration(node) && node.isTypeOnly;
        if (specifier && ts.isStringLiteralLike(specifier)) {
            const native = specifier.text.split(/[./\\]/).some(part => ["siyuan", "frontend", "backend", "backend_core", "exec_provider"].includes(part));
            const remote = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && specifier.text.startsWith("https://esm.sh/");
            if (native || !typeOnly && !allowed.test(specifier.text) && !remote) {
                errors.push(`${file}: Forbidden prefab import "${specifier.text}"; use relative helpers, host externals or dynamic import() from https://esm.sh/.`);
            }
        }
        const member = ts.isPropertyAccessExpression(node) ? node.name.text
            : ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : "";
        const target = member && (node as ts.PropertyAccessExpression).expression.getText(tree);
        if (target === "window" && member === "siyuan") errors.push(`${file}: Native globals are forbidden in prefab entries.`);
        ts.forEachChild(node, visit);
    }
    visit(tree);
    return errors;
}
