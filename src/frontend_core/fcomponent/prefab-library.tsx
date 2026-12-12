import { createLibrary, defineComponent, type DefinedComponent, type LibraryDefinition, type RendererProps } from "@openuidev/react-lang";
import { useSyncExternalStore } from "react";
import { z } from "zod/v4";

export function createPrefabLibraries({ components, actions, root = "Stack" }: LibraryDefinition, compact: DefinedComponent[] = []) {
    const Stack = defineComponent({ name: "Stack", description: "Vertical prefab layout", props: z.object({
        children: z.array(components.length ? z.union(components.map(component => component.ref)) : z.never()),
    }), component: ({ props, renderNode }) => <div className="ontology-openui-stack">{renderNode(props.children)}</div> });
    return {
        library: createLibrary({ root, components: [Stack, ...components], actions }),
        compactLibrary: createLibrary({ root, components: [Stack, ...compact] }),
        css: "", toolsForSource: undefined as undefined | ((source: string) => RendererProps["toolProvider"]), onAction: undefined as RendererProps["onAction"],
    };
}

let libraries = createPrefabLibraries({ components: [] });
const listeners = new Set<() => void>();
export const subscribePrefabLibraries = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getPrefabLibraries = () => libraries;
export function setPrefabLibraries(next: typeof libraries) {
    libraries = next;
    for (const listener of listeners) listener();
}
export const usePrefabLibraries = () => useSyncExternalStore(subscribePrefabLibraries, getPrefabLibraries, getPrefabLibraries);
