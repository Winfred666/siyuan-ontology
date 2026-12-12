import { createLibrary, type DefinedComponent, type LibraryDefinition, type RendererProps } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { useSyncExternalStore } from "react";

export function createPrefabLibraries({ components, actions }: LibraryDefinition, compact: DefinedComponent[] = []) {
    return {
        library: openuiLibrary.extend({ components: { add: components }, actions: { add: actions } }),
        compactLibrary: createLibrary({ root: openuiLibrary.root, components: [openuiLibrary.components.Stack, ...compact] }),
        toolsForSource: undefined as undefined | ((source: string) => RendererProps["toolProvider"]), onAction: undefined as RendererProps["onAction"],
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
