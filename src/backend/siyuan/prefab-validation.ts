import ts from "typescript";

declare const __OPENUI_COMPONENT_NAMES__: string[];
const componentNames = typeof __OPENUI_COMPONENT_NAMES__ === "undefined"
    ? Object.keys((await import("@openuidev/react-ui/genui-lib")).openuiLibrary.components)
    : __OPENUI_COMPONENT_NAMES__;
const builtins = new Set(componentNames.map(name => name.toLowerCase()));

const hostImports = String.raw`(?:react(?:/jsx-runtime)?|react-dom(?:/client)?|@openuidev/(?:lang-core|react-lang)|recharts|zod(?:/v4)?|lucide-react|@d2lang/d2|react-arborist|@base-ui/react/(?:context-menu|tooltip)|@uiw/react-codemirror|@codemirror/(?:language|merge|lang-(?:css|javascript|json|markdown|python|yaml))|@lezer/highlight|(?:(?:\.\./|@/|src/)frontend_core/fcomponent/|\./)(?:runtime-host|openui-environment|document-icon))`;
const relativeImports = String.raw`\./[\w-][\w.-]*(?:\.(?:ts|tsx|css))?`;
export const prefabImports = String.raw`(?:${hostImports}|${relativeImports}|(?:\.\./|@/|src/)contracts/.+)`;
const allowed = new RegExp(`^(?:${hostImports}|${relativeImports})$`);

const schemaImports = /^(?:@openuidev\/lang-core|zod(?:\/v4)?|\.\/(?!runtime-host$|openui-environment$|document-icon$)(?:[a-z][\w-]*|[A-Z]\w*\.schema)(?:\.ts)?)$/;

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
    if (!/^[\w-][\w.-]*\.(?:tsx?|css)$/.test(file) || file.endsWith(".d.ts") || file.endsWith(".schema.tsx")) errors.push(`${file}: Runtime prefab entries must be flat TS/TSX/CSS files.`);
    if (file.endsWith(".css")) return errors;
    const schema = file.endsWith(".schema.ts");
    const renderer = file.endsWith(".tsx");
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, renderer ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    if (schema || /^[A-Z]/.test(file)) {
        const stem = file.replace(/(?:\.schema)?\.tsx?$/, "");
        const imports = tree.statements.filter(ts.isImportDeclaration).filter(item => !item.importClause?.isTypeOnly);
        const declarations = tree.statements.filter(ts.isVariableStatement).flatMap(statement => statement.declarationList.declarations);
        function resolve(value: ts.Expression | undefined) {
            if (!value || !ts.isIdentifier(value)) return value;
            return declarations.find(item => ts.isIdentifier(item.name) && item.name.text === value.text)?.initializer ?? value;
        }
        const exported = resolve(tree.statements.find(ts.isExportAssignment)?.expression);
        const call = exported && ts.isCallExpression(exported) ? exported : undefined;
        const definition = call ? resolve(call.arguments[0]) : exported;
        const properties: readonly ts.ObjectLiteralElementLike[] = definition && ts.isObjectLiteralExpression(definition) ? definition.properties : [];
        function property(key: string) {
            for (const item of properties) {
                if (!item.name || !(ts.isIdentifier(item.name) || ts.isStringLiteralLike(item.name)) || item.name.text !== key) continue;
                if (ts.isPropertyAssignment(item)) return item.initializer;
                if (ts.isShorthandPropertyAssignment(item) || ts.isMethodDeclaration(item)) return item.name;
            }
        }
        const name = resolve(property("name"));
        const component = property("component");
        const spreads = properties.filter(ts.isSpreadAssignment);
        let entry = name && ts.isStringLiteralLike(name) ? name.text : "";
        if (schema) {
            if (!/^[A-Z]\w*$/.test(stem) || entry !== stem) errors.push(`${file}: Schema name must match "${stem}".`);
            const factory = imports.flatMap(item => {
                const bindings = item.importClause?.namedBindings;
                return ts.isStringLiteral(item.moduleSpecifier) && item.moduleSpecifier.text === "@openuidev/lang-core"
                    && bindings && ts.isNamedImports(bindings) ? bindings.elements : [];
            }).find(item => !item.isTypeOnly && item.name.text === call?.expression.getText(tree));
            const kind = factory && (factory.propertyName ?? factory.name).text;
            const valid = kind === "defineComponent" ? property("props") && !property("params") && component?.kind === ts.SyntaxKind.NullKeyword
                : kind === "defineAction" && property("params") && !property("props") && !component;
            if (!valid || spreads.length) errors.push(`${file}: Export a headless defineComponent with component: null or defineAction.`);
        } else if (spreads.length || imports.some(item => ts.isStringLiteral(item.moduleSpecifier) && /\.schema(?:\.ts)?$/.test(item.moduleSpecifier.text))) {
            const sibling = `./${stem}.schema`;
            const binding = imports.find(item => ts.isStringLiteral(item.moduleSpecifier) && item.moduleSpecifier.text === sibling)?.importClause?.name;
            const spread = spreads[0]?.expression;
            const forwarded = !renderer && exported && ts.isIdentifier(exported) && exported.text === binding?.text;
            const matches = spread && ts.isIdentifier(spread) && spread.text === binding?.text
                && properties[0] === spreads[0] && spreads.length === 1;
            const view = renderer ? component && component.kind !== ts.SyntaxKind.NullKeyword : !component;
            if (!forwarded && (!matches || !view || name || property("props") || property("params"))) {
                errors.push(`${file}: Spread the default import from "${sibling}" without overriding name, props or params.`);
            }
            entry = stem;
        }
        const collision = [entry, stem].find(value => builtins.has(value.toLowerCase()));
        if (collision) errors.push(`${file}: "${collision}" conflicts with a built-in OpenUI component.`);
        const props = resolve(property("props") ?? property("params"));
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
        if (renderer) {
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
    }
    function visit(node: ts.Node) {
        const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
            : ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) ? node.moduleReference.expression
            : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
                || ts.isIdentifier(node.expression) && node.expression.text === "require") ? node.arguments[0] : undefined;
        const typeOnly = ts.isImportDeclaration(node) && node.importClause?.isTypeOnly || ts.isExportDeclaration(node) && node.isTypeOnly;
        if (specifier && !ts.isStringLiteralLike(specifier)) {
            if (schema) errors.push(`${file}: Require a literal schema import.`);
        } else if (specifier) {
            const native = specifier.text.split(/[./\\]/).some(part => ["siyuan", "frontend", "backend", "backend_core", "exec_provider"].includes(part));
            const permitted = schema ? schemaImports.test(specifier.text) : typeOnly || allowed.test(specifier.text);
            if (native || !permitted || specifier.text.startsWith("@openuidev/react-ui/")
                || specifier.text === "@d2lang/d2" && file !== "Diagram.tsx" || specifier.text === "react-arborist" && file !== "explorer-tree.tsx") {
                errors.push(`${file}: Forbidden prefab import "${specifier.text}"; use relative helpers or bundled host externals.`);
            }
        }
        const member = ts.isPropertyAccessExpression(node) ? node.name.text
            : ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : "";
        const target = member && (node as ts.PropertyAccessExpression).expression.getText(tree);
        if (target === "window" && member === "siyuan") errors.push(`${file}: Native globals are forbidden in prefab entries.`);
        if (schema && ts.isIdentifier(node) && ["React", "window", "document", "navigator", "HTMLElement"].includes(node.text)) {
            errors.push(`${file}: Headless schemas cannot use ${node.text}.`);
        }
        ts.forEachChild(node, visit);
    }
    visit(tree);
    return errors;
}
