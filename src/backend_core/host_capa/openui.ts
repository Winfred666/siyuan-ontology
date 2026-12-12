import { createParser, evaluate, evaluateElementProps, isElementNode, walkAST, type ASTNode, type Library } from "@openuidev/lang-core";
import { z } from "zod/v4";

const noBindings = { getState: () => undefined, resolveRef: () => undefined };

function isStatic(value: unknown, library: Library): boolean {
    if (!value || typeof value !== "object") return true;
    if (isElementNode(value)) return value.hasDynamicProps === false || Object.values(value.props).every(prop => isStatic(prop, library));
    if ("steps" in value && Array.isArray(value.steps)) return false;
    if (!("k" in value) || typeof value.k !== "string") return Object.values(value).every(child => isStatic(child, library));
    let safe = true;
    walkAST(value as ASTNode, node => {
        if (node.k === "Comp") {
            if (node.fn || !node.mappedProps || !Object.hasOwn(library.components, node.name)) safe = false;
        } else if (["Ref", "StateRef", "RuntimeRef", "Assign", "Ph"].includes(node.k)) safe = false;
    });
    return safe;
}

async function inspect(value: unknown, library: Library): Promise<unknown> {
    if (Array.isArray(value)) return Promise.all(value.map(item => inspect(item, library)));
    if (!value || typeof value !== "object") return value;
    if (isElementNode(value)) {
        const resolved = isStatic(value, library);
        const element = resolved ? evaluateElementProps(value, { library, ctx: noBindings, store: null }) : value;
        const props = await inspect(element.props, library);
        if (resolved) {
            const result = await z.safeParseAsync(library.components[value.typeName].props, props);
            if (!result.success) throw new Error(result.error.issues[0].message);
        }
        return props;
    }
    if ("k" in value && value.k === "Comp" && "args" in value && Array.isArray(value.args)) {
        if (!isStatic(value, library)) return inspect(value.args, library);
        return inspect(evaluate(value as ASTNode, noBindings), library);
    }
    const object: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) object[key] = await inspect(child, library);
    return object;
}

export async function validateOpenUI(sources: string[], library: Library) {
    const parser = createParser(library.toJSONSchema(), library.root);
    for (const source of sources) {
        const { root, rootExpression, meta } = parser.parse(source);
        const error = meta.errors.find(issue => issue.severity !== "warning");
        if (error) throw new Error(error.message);
        if (meta.incomplete || meta.unresolved.length || (!root && !rootExpression)) throw new Error("Response could not be parsed as valid openui-lang");
        await inspect(root ?? rootExpression, library);
    }
}
