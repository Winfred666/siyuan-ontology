import ts from "typescript";

export const prefabImports = String.raw`(?:@(?:openuidev|codemirror|lezer|uiw)/.+|@base-ui/react(?:/.+)?|lucide-react|react-arborist|react(?:/.+)?|zod(?:/v4)?|\./[\w.-]+|(?:\.\./|@/|src/)(?:contracts|frontend_core)/.+)`;
const allowed = new RegExp(`^${prefabImports}$`);

export function lintPrefabSource(file: string, source: string): string[] {
    const errors: string[] = [];
    if (!/^[\w-][\w.-]*\.tsx?$/.test(file) || file.endsWith(".d.ts")) errors.push(`${file}: Runtime prefab entries must be flat TS/TSX files.`);
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    function visit(node: ts.Node) {
        const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
            : ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) ? node.moduleReference.expression
            : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                || ts.isIdentifier(node.expression) && node.expression.text === "require") ? node.arguments[0] : undefined;
        if (specifier && ts.isStringLiteralLike(specifier) && (!allowed.test(specifier.text)
            || specifier.text.split(/[./\\]/).some(part => ["siyuan", "frontend", "backend", "backend_core", "exec_provider"].includes(part)))) {
            errors.push(`${file}: Forbidden prefab import "${specifier.text}"; use prefab-local code, shared contexts or contracts.`);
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
