import { createParser, type RendererProps } from "@openuidev/react-lang";
import { isElementNode } from "@openuidev/lang-core";

function hasChild(value: unknown): boolean {
    return !!value && typeof value === "object" && (isElementNode(value) || Object.values(value).some(hasChild));
}

export function createPrefabNameResolver(library: RendererProps["library"]) {
    let parser: ReturnType<typeof createParser>;
    return (source: string) => {
        parser ??= createParser(library.toJSONSchema(), library.root);
        const { root, meta } = parser.parse(source);
        if (!root || meta.incomplete || meta.unresolved.length || meta.errors.length || hasChild(root.props)) return;
        return library.components[root.typeName]?.name;
    };
}
