import type { Plugin } from "siyuan";
import type { Viewport } from "@xyflow/react";
import { debounce } from "../../frontend_core/fgeneral/debounce";

const CAMERA_KEY = "graph_base_camera";

function readCamera(value: Record<string, unknown>): Viewport | undefined {
    const { x, y, zoom } = value;
    if (typeof x !== "number" || typeof y !== "number" || typeof zoom !== "number" ||
        ![x, y, zoom].every(Number.isFinite) || zoom < 0.01 || zoom > 2) return;
    return { x, y, zoom };
}

export function createCanvasCamera(plugin: Pick<Plugin, "loadData" | "saveData">) {
    const loaded = plugin.loadData(CAMERA_KEY).then((raw: unknown): Record<string, unknown> =>
        raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {});
    const saveCamera = debounce(async (camera: Viewport) => {
        const data = await loaded;
        const valid = readCamera(camera);
        if (!valid) throw new Error("Invalid canvas camera.");
        if (data.x === valid.x && data.y === valid.y && data.zoom === valid.zoom) return;
        const next = { ...data, ...valid };
        const result: unknown = await plugin.saveData(CAMERA_KEY, next);
        if (result && typeof result === "object" && "code" in result && result.code !== 0) throw new Error("Could not save canvas camera.");
        Object.assign(data, next);
    });
    return {
        async loadCamera() {
            await saveCamera.flush();
            return readCamera(await loaded);
        },
        saveCamera, flushCamera: saveCamera.flush,
    };
}
