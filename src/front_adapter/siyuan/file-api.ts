import { parseCanvas, type CanvasDocument } from "../../contracts/document";
import { CanvasFileMissing, type CanvasStore } from "../../contracts/canvas-store";
import { canvasPath } from "./canvas-path";

export { CanvasFileMissing };

export async function readCanvas(path: string): Promise<CanvasDocument> {
    const response = await fetch("/api/file/getFile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: canvasPath(path) }),
    });
    if (response.status === 404) throw new CanvasFileMissing("File not found. Use New to create it.");
    if (!response.ok) throw new Error(`Could not read canvas (HTTP ${response.status}).`);
    const value: unknown = await response.json();
    if (isResponse(value) && value.code === 404) throw new CanvasFileMissing("File not found. Use New to create it.");
    if (isResponse(value) && value.code !== 0) throw new Error(value.msg || "Could not read canvas.");
    return parseCanvas(value);
}

export async function writeCanvas(path: string, document: CanvasDocument): Promise<void> {
    const form = new FormData();
    form.append("path", canvasPath(path));
    form.append("isDir", "false");
    const runtime = window as unknown as { siyuan?: { ws?: { app?: { appId?: string } } } };
    const appId = runtime.siyuan?.ws?.app?.appId;
    if (appId) form.append("app", appId);
    form.append("file", new Blob([JSON.stringify(document, null, 2) + "\n"], { type: "application/json" }), "canvas.canvas");
    const response = await fetch("/api/file/putFile", { method: "POST", body: form });
    if (!response.ok) throw new Error(`Could not save canvas (HTTP ${response.status}).`);
    const result: unknown = await response.json();
    if (!isResponse(result)) throw new Error("Invalid SiYuan save response.");
    if (result.code !== 0) throw new Error(result.msg || "Could not save canvas.");
}

function isResponse(value: unknown): value is { code: number; msg?: string } {
    return typeof value === "object" && value !== null && "code" in value && typeof value.code === "number";
}

export const canvasStore: CanvasStore = { readCanvas, writeCanvas };
