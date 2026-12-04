export type A2UIValue = string | number | boolean | null | readonly A2UIValue[] | { [key: string]: A2UIValue };

export interface A2UIComponent {
    id: string;
    component: string;
    [property: string]: A2UIValue;
}

export interface A2UIMessageBodies {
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
        path?: string;
        value: A2UIValue;
    };
}

export type A2UIMessage = {
    [Kind in keyof A2UIMessageBodies]: { version: "1.0" }
        & { [Key in Kind]: A2UIMessageBodies[Key] }
        & { [Key in Exclude<keyof A2UIMessageBodies, Kind>]?: never }
}[keyof A2UIMessageBodies];

export type A2UIPayload = string | readonly A2UIMessage[];

export interface A2UIPrefabDescriptor {
    type: "a2ui";
    payload: A2UIPayload;
}
