export const CELL = 20;
export const FRAME_PAD = 20;
export const FRAME_TOP = 52;

/** @typedef {import("../../contracts/vault-graph").VaultNodeGeometry} Rect */

/**
 * @param {Rect} a
 * @param {Rect} b
 */
export function overlaps(a, b) {
    return a.x < b.x + b.width + CELL && b.x < a.x + a.width + CELL &&
        a.y < b.y + b.height + CELL && b.y < a.y + a.height + CELL;
}

/**
 * @param {Rect[]} items
 * @param {Rect} bounds
 * @param {boolean} rows
 */
export function wrap(items, bounds, rows, span = rows ? bounds.width : bounds.height) {
    let x = FRAME_PAD, y = FRAME_TOP, right = 0, bottom = 0;
    const positions = [];
    const order = items.map((_, i) => i).sort((a, b) => rows ? items[b].height - items[a].height : items[b].width - items[a].width);
    for (const i of order) {
        const item = items[i];
        if (rows && x > FRAME_PAD && x + item.width + FRAME_PAD > span) {
            x = FRAME_PAD;
            y = bottom + CELL;
        } else if (!rows && y > FRAME_TOP && y + item.height + FRAME_PAD > span) {
            x = right + CELL;
            y = FRAME_TOP;
        }
        positions[i] = { x, y };
        right = Math.max(right, x + item.width);
        bottom = Math.max(bottom, y + item.height);
        if (rows) x += item.width + CELL;
        else y += item.height + CELL;
    }
    return { positions, width: Math.max(bounds.width, right + FRAME_PAD), height: Math.max(bounds.height, bottom + FRAME_PAD) };
}
