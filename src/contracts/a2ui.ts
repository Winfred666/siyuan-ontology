/**
 * A2UI 1.0 wire messages, not a component-tree dialect.
 * https://a2ui.org/concepts/messages/
 * https://a2ui.org/specification/v1_0/agent_to_renderer.json
 * Catalog schemas validate component properties; consumers parse/validate raw text.
 */
export type A2UIValue = string | number | boolean | null | readonly A2UIValue[] | { [key: string]: A2UIValue };

/** Flat component definitions reference children by ID, with one root named "root". */
export interface A2UIComponent {
    id: string;
    component: string;
    [property: string]: A2UIValue;
}

interface A2UIMessageBodies {
    createSurface: {
        surfaceId: string;
        catalogId?: string;
        sendDataModel?: boolean;
        components?: readonly A2UIComponent[];
        dataModel?: Record<string, A2UIValue>;
        metadata?: { extensions?: Record<string, A2UIValue> };
    };
    updateComponents: {
        surfaceId: string;
        components: readonly A2UIComponent[];
    };
    updateDataModel: {
        surfaceId: string;
        /** RFC 6901 JSON Pointer; omitted or "/" replaces the root data model. */
        path?: string;
        /** A null value deletes the key at path in A2UI 1.0. */
        value: A2UIValue;
    };
}

/** Each wire envelope contains the official version and exactly one message key. */
export type A2UIMessage = {
    [Kind in keyof A2UIMessageBodies]: { version: "1.0" }
        & { [Key in Kind]: A2UIMessageBodies[Key] }
        & { [Key in Exclude<keyof A2UIMessageBodies, Kind>]?: never }
}[keyof A2UIMessageBodies];

/** Raw JSONL / serialized JSON array text, or the decoded message array, in order. */
export type A2UIPayload = string | readonly A2UIMessage[];

/**
 * *.a2ui document body -> payload -> A2UI message processor -> catalog renderer.
 * WebView resolves through a2ui-catalog.json to the injected host view.
 * This read projection adds no document attributes or storage port; canvas layout
 * remains in the existing graph_base geometry persistence.
 */
export interface A2UIPrefabDescriptor {
    type: "a2ui";
    payload: A2UIPayload;
}
