import ts from "typescript";

const hostImports = String.raw`(?:react(?:/jsx-runtime)?|react-dom(?:/client)?|@openuidev/react-lang|recharts|zod(?:/v4)?|lucide-react|@d2lang/d2|react-arborist|@base-ui/react/(?:context-menu|tooltip)|@uiw/react-codemirror|@codemirror/(?:language|merge|lang-(?:css|javascript|json|markdown|python|yaml))|@lezer/highlight|(?:(?:\.\./|@/|src/)frontend_core/fcomponent/|\./)(?:runtime-host|openui-environment|document-icon))`;
const relativeImports = String.raw`\./[\w-][\w.-]*(?:\.(?:ts|tsx|css))?`;
export const prefabImports = String.raw`(?:${hostImports}|${relativeImports}|(?:\.\./|@/|src/)contracts/.+)`;
const allowed = new RegExp(`^(?:${hostImports}|${relativeImports})$`);

function omittable(schema: ts.Expression): boolean {
    if (!ts.isCallExpression(schema)) return false;
    const callee = schema.expression;
    if (ts.isIdentifier(callee)) return callee.text === "reactive" && !!schema.arguments[0] && omittable(schema.arguments[0]);
    if (!ts.isPropertyAccessExpression(callee)) return false;
    if (callee.name.text === "optional" || callee.name.text === "default") return true;
    return callee.name.text !== "array" && omittable(callee.expression);
}

export function lintPrefabSource(file: string, source: string): string[] {
    const errors: string[] = [];
    if (!/^[\w-][\w.-]*\.(?:tsx?|css)$/.test(file) || file.endsWith(".d.ts")) errors.push(`${file}: Runtime prefab entries must be flat TS/TSX/CSS files.`);
    if (file.endsWith(".css")) return errors;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    if (/^[A-Z].*\.tsx$/.test(file)) {
        const declarations = tree.statements.filter(ts.isVariableStatement).flatMap(statement => statement.declarationList.declarations);
        function resolve(value: ts.Expression | undefined) {
            if (!value || !ts.isIdentifier(value)) return value;
            return declarations.find(item => ts.isIdentifier(item.name) && item.name.text === value.text)?.initializer;
        }
        const exported = resolve(tree.statements.find(ts.isExportAssignment)?.expression);
        const definition = exported && ts.isCallExpression(exported) ? exported.arguments[0] : exported;
        function property(key: string) {
            if (!definition || !ts.isObjectLiteralExpression(definition)) return;
            for (const item of definition.properties) {
                if (ts.isPropertyAssignment(item) && (ts.isIdentifier(item.name) || ts.isStringLiteralLike(item.name))
                    && item.name.text === key) return item.initializer;
                if (ts.isShorthandPropertyAssignment(item) && item.name.text === key) return item.name;
            }
        }
        const name = property("name");
        const entry = name && ts.isStringLiteralLike(name) ? name.text : "";
        const props = resolve(property("props"));
        if (props && ts.isCallExpression(props) && ts.isPropertyAccessExpression(props.expression) && props.expression.name.text === "object") {
            const fields = new Map<string, ts.Expression>();
            const active = new Set<ts.ObjectLiteralExpression>();
            function collect(expression: ts.Expression | undefined) {
                const shape = resolve(expression);
                if (!shape || !ts.isObjectLiteralExpression(shape) || active.has(shape)) return;
                active.add(shape);
                for (const field of shape.properties) {
                    if (ts.isSpreadAssignment(field)) collect(field.expression);
                    else if (ts.isPropertyAssignment(field) || ts.isShorthandPropertyAssignment(field)) {
                        const key = ts.isStringLiteralLike(field.name) ? field.name.text : field.name.getText(tree);
                        const schema = resolve(ts.isPropertyAssignment(field) ? field.initializer : field.name);
                        if (schema) fields.set(key, schema);
                    }
                }
                active.delete(shape);
            }
            collect(props.arguments[0]);
            let firstOptional: string | undefined;
            for (const [key, schema] of fields) {
                if (omittable(schema)) firstOptional ??= key;
                else if (firstOptional !== undefined) errors.push(`${file}: Move required field "${key}" before optional or defaulted field "${firstOptional}".`);
            }
        }
        const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.JSX, source);
        let examples = 0;
        for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
            if (token !== ts.SyntaxKind.SingleLineCommentTrivia && token !== ts.SyntaxKind.MultiLineCommentTrivia) continue;
            for (const [href] of scanner.getTokenText().matchAll(/openui:\/\/[^\s*]+/g)) {
                try { if (entry && new URL(href).hostname.toLowerCase() === entry.toLowerCase()) examples++; } catch { continue; }
            }
        }
        if (examples !== 1) errors.push(`${file}: Require one openui://${entry || "<ComponentName>"} usage comment matching the exported component name and original model params.`);
    }
    function visit(node: ts.Node) {
        const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
            : ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) ? node.moduleReference.expression
            : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                || ts.isIdentifier(node.expression) && node.expression.text === "require") ? node.arguments[0] : undefined;
        const typeOnly = ts.isImportDeclaration(node) && node.importClause?.isTypeOnly || ts.isExportDeclaration(node) && node.isTypeOnly;
        if (specifier && ts.isStringLiteralLike(specifier)) {
            const native = specifier.text.split(/[./\\]/).some(part => ["siyuan", "frontend", "backend", "backend_core", "exec_provider"].includes(part));
            if (native || specifier.text === "@d2lang/d2" && file !== "Diagram.tsx" || specifier.text === "react-arborist" && file !== "explorer-tree.tsx" || !typeOnly && !allowed.test(specifier.text)) {
                errors.push(`${file}: Forbidden prefab import "${specifier.text}"; use relative helpers or bundled host externals.`);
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
