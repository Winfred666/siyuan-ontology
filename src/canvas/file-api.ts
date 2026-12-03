import { canvasPath, parseCanvas, type CanvasDocument } from "./document";

export class CanvasFileMissing extends Error {}

export async function readCanvas(path: string): Promise<CanvasDocument> {
    const response = await fetch("/api/file/getFile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: canvasPath(path) }),
    });
    if (response.status === 404) throw new CanvasFileMissing("File not found. Use New to create it.");
    if (!response.ok) throw new Error(`Could not read canvas (HTTP ${response.status}).`);
    const value = await response.json();
    if (value?.code === 404) throw new CanvasFileMissing("File not found. Use New to create it.");
    if (typeof value?.code === "number" && value.code !== 0) throw new Error(value.msg || "Could not read canvas.");
    return parseCanvas(value);
}

export async function writeCanvas(path: string, document: CanvasDocument): Promise<void> {
    const form = new FormData();
    form.append("path", canvasPath(path));
    form.append("isDir", "false");
    const appId = window.siyuan?.ws?.app?.appId;
    if (appId) form.append("app", appId);
    form.append("file", new Blob([JSON.stringify(document, null, 2) + "\n"], { type: "application/json" }), "canvas.canvas");
    const response = await fetch("/api/file/putFile", { method: "POST", body: form });
    if (!response.ok) throw new Error(`Could not save canvas (HTTP ${response.status}).`);
    const result = await response.json();
    if (result.code !== 0) throw new Error(result.msg || "Could not save canvas.");
}
