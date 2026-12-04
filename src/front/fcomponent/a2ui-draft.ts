import type { A2UIPayload, A2UIMessage } from "../../contracts/a2ui";
import { readA2UISurfaces } from "./a2ui-model";

export interface SavedA2UI {
    id: string;
    blockId: string;
    payload: string;
    markdown: string;
}

export interface A2UIAuthoring {
    load(id: string): Promise<SavedA2UI>;
    save(payload: string, target?: SavedA2UI, parentId?: string, created?: (id: string) => void): Promise<SavedA2UI>;
}

export function payloadText(payload: A2UIPayload): string {
    return typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
}

export function selectSurface(source: string, id: string): A2UIMessage[] {
    readA2UISurfaces(source);
    const messages = (source.trim().startsWith("[") ? JSON.parse(source)
        : source.split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line) as unknown)) as A2UIMessage[];
    return messages.filter(message => (message.createSurface ?? message.updateComponents ?? message.updateDataModel).surfaceId === id);
}
