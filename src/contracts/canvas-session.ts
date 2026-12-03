import type { CanvasDocument, CanvasNode } from "./document";

export interface CanvasSessionState {
    path: string;
    document: CanvasDocument | null;
    dirty: boolean;
    busy: boolean;
    error: string;
}

/** Adapters own persistence, missing-file handling and discard confirmation. */
export interface CanvasSession {
    /** Keep the snapshot stable until state changes, then notify subscribers. */
    getSnapshot(): Readonly<CanvasSessionState>;
    subscribe(listener: () => void): () => void;
    /** Open/New confirm discard internally; failures become display state. */
    open(path: string): Promise<void>;
    /** Open an existing canvas or create an empty document only if missing. */
    newDocument(path: string): Promise<void>;
    save(document: CanvasDocument): Promise<void>;
    markDirty(): void;
    confirmDiscard(): Promise<boolean>;
}

export interface CanvasLinkPresentation {
    label: string;
    canOpen: boolean;
}

/** Consumers render semantic references without inspecting URI schemes. */
export interface CanvasLinkActions {
    presentLink(node: CanvasNode): CanvasLinkPresentation;
    openLink(node: CanvasNode): void;
}
