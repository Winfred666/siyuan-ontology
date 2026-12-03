import type { CanvasDocument } from "./document";

export class CanvasFileMissing extends Error {}

export interface CanvasStore {
    readCanvas(path: string): Promise<CanvasDocument>;
    writeCanvas(path: string, document: CanvasDocument): Promise<void>;
}
