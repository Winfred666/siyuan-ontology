import { MarkerType, SelectionMode, type Edge } from "@xyflow/react";
import type { VaultGeometry, VaultGraph, VaultNode, VaultNodeGeometry } from "../../contracts/vault-graph";
import type { CanvasCardNode } from "../fcomponent/canvas-card";

export const CELL = 20;
export const CARD_MIN = { width: 60, height: 60 };
export const CANVAS_INTERACTION = {
    nodesConnectable: false, edgesFocusable: false, selectNodesOnDrag: false, deleteKeyCode: null,
    selectionOnDrag: true, selectionMode: SelectionMode.Partial, selectionKeyCode: null, multiSelectionKeyCode: "Shift",
    panOnDrag: false, panActivationKeyCode: "Space", snapToGrid: true, snapGrid: [CELL, CELL] as [number, number],
};
export const FRAME_MIN = { width: 320, height: 180 };
const FRAME_PAD = 20;
const FRAME_TOP = 52;

function separateSiblings(nodes: CanvasCardNode[], pinned: ReadonlySet<string>) {
    const ordered = [...nodes].sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) ||
        b.position.y - a.position.y || a.position.x - b.position.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (let pass = 0; pass < 32; pass++) {
        let changed = false;
        for (let i = 0; i < ordered.length; i++) {
            const anchor = ordered[i];
            for (const other of ordered.slice(i + 1)) {
                if (pinned.has(other.id)) continue;
                const dx = other.position.x + other.width! / 2 - anchor.position.x - anchor.width! / 2;
                const dy = other.position.y + other.height! / 2 - anchor.position.y - anchor.height! / 2;
                const overlapX = (anchor.width! + other.width!) / 2 + CELL - Math.abs(dx);
                const overlapY = (anchor.height! + other.height!) / 2 + CELL - Math.abs(dy);
                if (overlapX <= 0 || overlapY <= 0) continue;
                const directionY = dx === 0 && dy === 0 ? 1 : dy;
                const scale = Math.min(overlapX / Math.abs(dx), overlapY / Math.abs(directionY));
                other.position.x += Math.sign(dx) * Math.ceil(Math.abs(dx) * scale / CELL) * CELL;
                other.position.y += Math.sign(directionY) * Math.ceil(Math.abs(directionY) * scale / CELL) * CELL;
                changed = true;
            }
        }
        if (!changed) break;
    }
}

function groupChildren(nodes: CanvasCardNode[]) {
    const children = new Map<string | undefined, CanvasCardNode[]>();
    for (const node of nodes) {
        const siblings = children.get(node.parentId) ?? [];
        siblings.push(node);
        children.set(node.parentId, siblings);
    }
    return children;
}

export function layoutCanvas(nodes: CanvasCardNode[], edits: VaultGeometry = {}, pinnedIds: Iterable<string> = Object.keys(edits)): CanvasCardNode[] {
    const updated = nodes.map(node => {
        const { x = node.position.x, y = node.position.y, width = node.width!, height = node.height! } = edits[node.id] ?? {};
        return { ...node, position: { x, y }, width, height };
    });
    const pinned = new Set(pinnedIds);
    const children = groupChildren(updated);
    for (const node of [...updated].reverse()) {
        if (pinned.has(node.id) && node.parentId) pinned.add(node.parentId);
        const siblings = children.get(node.id);
        if (!siblings?.length) continue;
        separateSiblings(siblings, pinned);
        const left = Math.min(0, ...siblings.map(child => child.position.x - FRAME_PAD));
        const top = Math.min(0, ...siblings.map(child => child.position.y - FRAME_TOP));
        node.position.x += left;
        node.position.y += top;
        for (const child of siblings) {
            child.position.x -= left;
            child.position.y -= top;
        }
        node.width = Math.max(FRAME_MIN.width, node.width! - left, ...siblings.map(child => child.position.x + child.width! + FRAME_PAD));
        node.height = Math.max(FRAME_MIN.height, node.height! - top, ...siblings.map(child => child.position.y + child.height! + FRAME_PAD));
    }
    separateSiblings(children.get(undefined) ?? [], pinned);
    return updated;
}

export function projectGraph(graph: VaultGraph, ports: Omit<CanvasCardNode["data"], "record">): { nodes: CanvasCardNode[]; edges: Edge[] } {
    const ids = new Set(graph.nodes.map(node => node.id));
    const children = new Map<string | undefined, VaultNode[]>();
    for (const record of [...graph.nodes].sort((a, b) => a.id.localeCompare(b.id))) {
        const parentId = record.parentId && ids.has(record.parentId) ? record.parentId : undefined;
        const siblings = children.get(parentId) ?? [];
        siblings.push(record);
        children.set(parentId, siblings);
    }
    const layout = (parentId?: string): CanvasCardNode[] => {
        const siblings = children.get(parentId) ?? [];
        const groups = siblings.map(record => {
            const descendants = layout(record.id);
            const direct = descendants.filter(node => node.parentId === record.id);
            const saved = graph.geometry[record.id];
            const width = direct.length
                ? Math.max(FRAME_MIN.width, saved?.width ?? 0, ...direct.map(node => node.position.x + node.width! + FRAME_PAD))
                : Math.max(CARD_MIN.width, saved?.width ?? (record.prefab?.type === "openui" ? 480 : CARD_MIN.width));
            const height = direct.length
                ? Math.max(FRAME_MIN.height, saved?.height ?? 0, ...direct.map(node => node.position.y + node.height! + FRAME_PAD))
                : Math.max(CARD_MIN.height, saved?.height ?? (record.prefab?.type === "openui" ? 320 : CARD_MIN.height));
            const node: CanvasCardNode = {
                id: record.id, type: direct.length ? "frame" : "canvas", parentId,
                data: { record, ...ports }, position: { x: saved?.x ?? 0, y: saved?.y ?? 0 }, width, height,
            };
            return { node, descendants, saved };
        });
        const placed = groups.filter(group => group.saved).map(({ node }) => node);
        let nextX = Math.max(parentId ? FRAME_PAD : 0, ...placed.map(node => node.position.x + node.width! + CELL));
        let nextY = Math.max(parentId ? FRAME_TOP : 0, ...placed.map(node => node.position.y + node.height! + CELL));
        return groups.flatMap(({ node, descendants, saved }) => {
            if (!saved) {
                // TODO: Improve new-card positioning, especially first-link attraction/drag toward its neighbor.
                node.position = { x: Math.ceil(nextX / CELL) * CELL, y: Math.ceil(nextY / CELL) * CELL };
                nextX = node.position.x + node.width! + CELL;
                nextY = node.position.y + node.height! + CELL;
            }
            return [node, ...descendants];
        });
    };
    return {
        nodes: layoutCanvas(layout(), {}, Object.keys(graph.geometry)),
        edges: graph.edges.filter(edge => !edge.id.startsWith("hierarchy:")).map(edge => ({
            ...edge, type: "floating", markerEnd: { type: MarkerType.ArrowClosed },
        })),
    };
}

export function nodeGeometry(nodes: CanvasCardNode[], ids: Set<string>): VaultGeometry {
    return Object.fromEntries(nodes.filter(node => ids.has(node.id)).map(node => [node.id, {
        x: Math.round(node.position.x), y: Math.round(node.position.y),
        width: Math.round(node.width ?? node.measured?.width ?? CARD_MIN.width),
        height: Math.round(node.height ?? node.measured?.height ?? CARD_MIN.height),
    }]));
}

export function compactFrame(nodes: CanvasCardNode[], id: string): VaultGeometry {
    const frame = nodes.find(node => node.id === id)!;
    const children = nodes.filter(node => node.parentId === id);
    const dx = Math.min(frame.width! - FRAME_MIN.width, ...children.map(node => node.position.x - FRAME_PAD));
    const dy = Math.min(frame.height! - FRAME_MIN.height, ...children.map(node => node.position.y - FRAME_TOP));
    const edits: VaultGeometry = { [id]: {
        x: frame.position.x + dx, y: frame.position.y + dy,
        width: Math.max(FRAME_MIN.width, ...children.map(node => node.position.x - dx + node.width! + FRAME_PAD)),
        height: Math.max(FRAME_MIN.height, ...children.map(node => node.position.y - dy + node.height! + FRAME_PAD)),
    } };
    for (const node of children) edits[node.id] = {
        x: node.position.x - dx, y: node.position.y - dy, width: node.width!, height: node.height!,
    };
    return edits;
}

function overlaps(a: VaultNodeGeometry, b: VaultNodeGeometry) {
    return a.x < b.x + b.width + CELL && b.x < a.x + a.width + CELL &&
        a.y < b.y + b.height + CELL && b.y < a.y + a.height + CELL;
}

function wrap(items: VaultNodeGeometry[], width: number, height: number, rows: boolean) {
    let x = FRAME_PAD, y = FRAME_TOP, right = 0, bottom = 0;
    const positions = items.map(item => {
        if (rows && x > FRAME_PAD && x + item.width + FRAME_PAD > width) {
            x = FRAME_PAD;
            y = bottom + CELL;
        } else if (!rows && y > FRAME_TOP && y + item.height + FRAME_PAD > height) {
            x = right + CELL;
            y = FRAME_TOP;
        }
        const position = { x, y };
        right = Math.max(right, x + item.width);
        bottom = Math.max(bottom, y + item.height);
        if (rows) x += item.width + CELL;
        else y += item.height + CELL;
        return position;
    });
    const overflow = Math.max(0, right + FRAME_PAD - width) + Math.max(0, bottom + FRAME_PAD - height);
    return { positions, overflow };
}

export function resizeFrame(nodes: CanvasCardNode[], id: string, target: VaultNodeGeometry): VaultGeometry {
    const children = groupChildren(nodes);
    for (const siblings of children.values()) siblings.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const frame = nodes.find(node => node.id === id)!;
    const fromLeft = target.x !== frame.position.x, fromTop = target.y !== frame.position.y;
    const width = Math.max(FRAME_MIN.width, target.width), height = Math.max(FRAME_MIN.height, target.height);

    function reflow(scale: number) {
        const edits: VaultGeometry = {};
        function fit(node: CanvasCardNode, rect: VaultNodeGeometry) {
            edits[node.id] = rect;
            const siblings = children.get(node.id);
            if (!siblings) return;
            const dx = node === frame ? node.position.x - target.x : 0;
            const dy = node === frame ? node.position.y - target.y : 0;
            const items = siblings.map(child => {
                const min = child.type === "frame" ? FRAME_MIN : CARD_MIN;
                const w = Math.max(min.width, Math.min(child.width!, rect.width - 2 * FRAME_PAD));
                const h = Math.max(min.height, Math.min(child.height!, rect.height - FRAME_TOP - FRAME_PAD));
                const item = {
                    x: child.position.x + dx, y: child.position.y + dy,
                    width: Math.round(min.width + (w - min.width) * scale),
                    height: Math.round(min.height + (h - min.height) * scale),
                };
                if (item.width < child.width! || item.height < child.height!) fit(child, item);
                else edits[child.id] = item;
                item.x = Math.max(FRAME_PAD, Math.min(item.x, rect.width - FRAME_PAD - item.width));
                item.y = Math.max(FRAME_TOP, Math.min(item.y, rect.height - FRAME_PAD - item.height));
                return item;
            });
            const inward = rect.width < node.width! || rect.height < node.height!;
            if (inward && items.some((a, i) => items.some((b, j) => j < i && overlaps(a, b)))) {
                const rows = wrap(items, rect.width, rect.height, true);
                const columns = wrap(items, rect.width, rect.height, false);
                const best = rect.width === node.width ? rows : rect.height === node.height ? columns :
                    rows.overflow <= columns.overflow ? rows : columns;
                items.forEach((item, i) => Object.assign(item, best.positions[i]));
            }
            rect.width = Math.max(rect.width, ...items.map(item => item.x + item.width + FRAME_PAD));
            rect.height = Math.max(rect.height, ...items.map(item => item.y + item.height + FRAME_PAD));
        }
        const result = { ...target, width, height };
        fit(frame, result);
        if (fromLeft) result.x += target.width - result.width;
        if (fromTop) result.y += target.height - result.height;
        return { edits, result };
    }

    const preferred = reflow(1);
    if (preferred.result.width === width && preferred.result.height === height) return preferred.edits;
    const minimum = reflow(0);
    if (preferred.result.width === minimum.result.width && preferred.result.height === minimum.result.height) return preferred.edits;
    let best = minimum, low = 0, high = 1;
    while (high - low > 1 / 256) {
        const attempt = reflow((low + high) / 2);
        if (attempt.result.width <= minimum.result.width && attempt.result.height <= minimum.result.height) {
            best = attempt;
            low = (low + high) / 2;
        } else high = (low + high) / 2;
    }
    return best.edits;
}
