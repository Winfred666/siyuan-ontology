import type { VaultNodeGeometry } from "../contracts/vault-graph";

export function validGeometry(value: VaultNodeGeometry | undefined): value is VaultNodeGeometry {
    return !!value && [value.x, value.y, value.width, value.height].every(Number.isFinite) && value.width > 0 && value.height > 0;
}

export type Rectangle = { x: number; y: number; width: number; height: number };
export type LayoutOptions = { action: "pack" | "stack" | "align" | "distribute" | "move_group"; gap?: number; axis?: string; edge?: string; dx?: number; dy?: number };
const overlap = (a: Rectangle, b: Rectangle, gap: number) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;

export function bounds(rects: Rectangle[]): Rectangle {
    const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y));
    return { x, y, width: Math.max(...rects.map(r => r.x + r.width)) - x, height: Math.max(...rects.map(r => r.y + r.height)) - y };
}

export function freeRectangle(origin: Rectangle, obstacles: Rectangle[], gap = 24, side?: "right" | "below" | "left" | "above"): Rectangle {
    const xs = new Set([origin.x, ...obstacles.flatMap(r => [r.x + r.width + gap, r.x - origin.width - gap])]);
    const ys = new Set([origin.y, ...obstacles.flatMap(r => [r.y + r.height + gap, r.y - origin.height - gap])]);
    const choices = [...xs].flatMap(x => [...ys].map(y => ({ ...origin, x, y }))).filter(r =>
        !side || (side === "right" ? r.x >= origin.x : side === "left" ? r.x <= origin.x : side === "below" ? r.y >= origin.y : r.y <= origin.y));
    choices.sort((a, b) => (Math.abs(a.x - origin.x) + Math.abs(a.y - origin.y)) - (Math.abs(b.x - origin.x) + Math.abs(b.y - origin.y)) || a.y - b.y || a.x - b.x);
    const found = choices.find(rect => !obstacles.some(other => overlap(rect, other, gap)));
    if (!found) throw new Error("No free canvas rectangle found.");
    return found;
}

export function planGeometry(rects: Rectangle[], options: LayoutOptions, obstacles: Rectangle[] = [], anchor?: Rectangle): Rectangle[] {
    if (!rects.length || !rects.every(validGeometry)) throw new Error("Select nodes with valid saved geometry.");
    const gap = options.gap ?? (options.action === "stack" ? 20 : 24);
    if (!Number.isFinite(gap) || gap < 0) throw new Error("gap must be finite and nonnegative.");
    const box = bounds(rects), result = rects.map(r => ({ ...r }));
    if (options.action === "move_group") {
        const { dx = 0, dy = 0 } = options;
        if (![dx, dy].every(Number.isFinite)) throw new Error("Offsets must be finite.");
        return result.map(r => ({ ...r, x: r.x + dx, y: r.y + dy }));
    }
    if (options.action === "align") {
        const edges: Record<string, ["x" | "y", "width" | "height", number]> = { left: ["x", "width", 0], "center-x": ["x", "width", .5], right: ["x", "width", 1], top: ["y", "height", 0], "center-y": ["y", "height", .5], bottom: ["y", "height", 1] };
        const edge = edges[options.edge ?? ""];
        if (!edge) throw new Error("Choose left, center-x, right, top, center-y or bottom.");
        const [axis, size, factor] = edge;
        return result.map(r => ({ ...r, [axis]: box[axis] + box[size] * factor - r[size] * factor }));
    }
    if (options.action === "distribute") {
        if (!["horizontal", "vertical"].includes(options.axis ?? "")) throw new Error("Distribute axis is horizontal or vertical.");
        const axis = options.axis === "horizontal" ? "x" : "y", size = axis === "x" ? "width" : "height";
        const sorted = [...result].sort((a, b) => a[axis] - b[axis]);
        if (sorted.length > 2) {
            let start = sorted[0][axis];
            const spacing = (sorted[sorted.length - 1][axis] + sorted[sorted.length - 1][size] - start - sorted.reduce((n, r) => n + r[size], 0)) / (sorted.length - 1);
            for (const r of sorted) { r[axis] = start; start += r[size] + spacing; }
        }
        return result;
    }
    if (options.action === "stack") {
        if (!["row", "col"].includes(options.axis ?? "row")) throw new Error("Stack axis is row or col.");
        let offset = 0;
        for (const r of result) { r.x = options.axis === "col" ? 0 : offset; r.y = options.axis === "col" ? offset : 0; offset += (options.axis === "col" ? r.height : r.width) + gap; }
    } else {
        const width = Math.max(...rects.map(r => r.width), Math.sqrt(rects.reduce((n, r) => n + (r.width + gap) * (r.height + gap), 0)));
        const placed: Rectangle[] = [];
        for (const r of [...result].sort((a, b) => b.width * b.height - a.width * a.height)) {
            const xs = [0, ...placed.map(p => p.x + p.width + gap)], ys = [0, ...placed.map(p => p.y + p.height + gap)];
            const next = ys.flatMap(y => xs.map(x => ({ ...r, x, y }))).sort((a, b) => a.y - b.y || a.x - b.x)
                .find(p => p.x + p.width <= width && !placed.some(other => overlap(p, other, gap)));
            if (!next) throw new Error("Could not pack selection.");
            Object.assign(r, next); placed.push(r);
        }
    }
    const group = bounds(result);
    const origin = anchor ? { ...group, x: anchor.x + anchor.width + gap, y: anchor.y } : { ...group, x: box.x, y: box.y };
    const target = freeRectangle(origin, obstacles, gap, anchor ? "right" : undefined);
    return result.map(r => ({ ...r, x: r.x + target.x, y: r.y + target.y }));
}
