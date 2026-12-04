import { CELL } from "./flow";
import type { CanvasCardNode } from "../fcomponent/canvas-card";

export function draftPlacement(point: { x: number; y: number }, frames: CanvasCardNode[],
    bounds: (id: string) => { x: number; y: number; width: number; height: number }) {
    const frame = [...frames].reverse().find(node => {
        if (node.type !== "frame" || node.hidden) return false;
        const rect = bounds(node.id);
        return point.x >= rect.x && point.y >= rect.y && point.x < rect.x + rect.width && point.y < rect.y + rect.height;
    });
    const origin = frame ? bounds(frame.id) : { x: 0, y: 0 };
    return { parentId: frame?.id, position: {
        x: Math.max(frame ? CELL : -Infinity, Math.round((point.x - origin.x) / CELL) * CELL),
        y: Math.max(frame ? CELL * 3 : -Infinity, Math.round((point.y - origin.y) / CELL) * CELL),
    } };
}
