import { MarkerType, SelectionMode, type Edge, type XYPosition } from "@xyflow/react";
import type { VaultGeometry, VaultGraph, VaultNode, VaultNodeGeometry } from "../../contracts/vault-graph";
import type { CanvasCardNode } from "../fcomponent/canvas-card";
import { CELL, FRAME_PAD, FRAME_TOP, overlaps, wrap } from "./frame-packing.js";

export { CELL };
export const CARD_MIN = { width: 60, height: 60 };
export const CANVAS_INTERACTION = {
    nodesConnectable: false, edgesFocusable: false, selectNodesOnDrag: false, deleteKeyCode: null,
    selectionOnDrag: true, selectionMode: SelectionMode.Partial, selectionKeyCode: null, multiSelectionKeyCode: "Shift",
    panOnDrag: false, panActivationKeyCode: "Space", snapToGrid: true, snapGrid: [CELL, CELL] as [number, number],
};
export const FRAME_MIN = { width: 320, height: 180 };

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

export function layoutCanvas(nodes: CanvasCardNode[], edits: VaultGeometry = {}, pinnedIds: Iterable<string> = Object.keys(edits)): CanvasCardNode[] {
    const updated = nodes.map(node => {
        const { x = node.position.x, y = node.position.y, width = node.width!, height = node.height! } = edits[node.id] ?? {};
        return { ...node, position: { x, y }, width, height };
    });
    const pinned = new Set(pinnedIds);
    const children = new Map<string | undefined, CanvasCardNode[]>();
    for (const node of updated) {
        const siblings = children.get(node.parentId) ?? [];
        siblings.push(node);
        children.set(node.parentId, siblings);
    }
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
                ? Math.max(FRAME_MIN.width, saved?.width ?? Math.max(...direct.map(node => node.position.x + node.width! + FRAME_PAD)))
                : Math.max(CARD_MIN.width, saved?.width ?? (record.prefab?.type === "openui" ? 480 : CARD_MIN.width));
            const height = direct.length
                ? Math.max(FRAME_MIN.height, saved?.height ?? Math.max(...direct.map(node => node.position.y + node.height! + FRAME_PAD)))
                : Math.max(CARD_MIN.height, saved?.height ?? (record.prefab?.type === "openui" ? 320 : CARD_MIN.height));
            const node: CanvasCardNode = {
                id: record.id, type: direct.length ? "frame" : "canvas", parentId,
                data: { record, ...ports }, position: { x: saved?.x ?? 0, y: saved?.y ?? 0 }, width, height,
            };
            if (direct.length) {
                const bounds = { ...node.position, width, height };
                const positions = fitChildren(direct, bounds);
                node.width = bounds.width;
                node.height = bounds.height;
                direct.forEach((child, i) => { child.position = positions[i]; });
            }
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
    const nodes = layout();
    separateSiblings(nodes.filter(node => !node.parentId), new Set(Object.keys(graph.geometry)));
    return {
        nodes,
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

const ADOPTION_RADIUS_PX = 6;

function acceptsDrop(node: CanvasCardNode, x: number, y: number, zoom: number) {
    if (node.hidden || node.data.masked || node.data.record.hasDocument === false) return false;
    const width = node.width!, height = node.height!;
    if (node.type === "frame" && node.data.contentsVisible !== false) {
        return x >= 0 && x < width && y >= 0 && y < height;
    }
    const radius = Math.min(ADOPTION_RADIUS_PX / zoom, width / 8, height / 8);
    return Math.hypot(x - width / 2, y - height / 2) <= radius;
}

export function canvasDrop(nodes: CanvasCardNode[], moved: CanvasCardNode[], point: XYPosition, zoom = 1) {
    const ids = new Set(moved.map(node => node.id));
    const geometry = nodeGeometry(moved, ids);
    const moves = new Map<string, string | undefined>();
    const origin = { x: 0, y: 0, depth: 0 };
    const world = new Map<string, typeof origin>();
    const stationary: CanvasCardNode[] = [], dragged: CanvasCardNode[] = [];
    let target: typeof origin & { id?: string } = origin;
    for (const node of nodes) {
        const parent = node.parentId ? world.get(node.parentId) : origin;
        if (!parent || ids.has(node.id)) {
            dragged.push(node);
            continue;
        }
        stationary.push(node);
        const x = parent.x + node.position.x, y = parent.y + node.position.y, depth = parent.depth + 1;
        world.set(node.id, { x, y, depth });
        if (depth >= target.depth && acceptsDrop(node, point.x - x, point.y - y, zoom)) {
            target = { id: node.id, x, y, depth };
        }
    }
    for (const node of moved) {
        if (node.parentId === target.id || node.data.record.hasDocument === false) continue;
        const source = node.parentId ? world.get(node.parentId) : origin;
        if (!source) continue;
        moves.set(node.id, target.id);
        geometry[node.id]!.x = Math.round(node.position.x + source.x - target.x);
        geometry[node.id]!.y = Math.round(node.position.y + source.y - target.y);
    }
    if (!moves.size) return { geometry, moves };

    const ordered = stationary.concat(dragged.map(node => moves.has(node.id) ? { ...node, parentId: target.id } : node));
    const next = layoutCanvas(ordered, geometry, ordered.map(node => node.id));
    next.forEach((node, i) => {
        const before = ordered[i];
        if (node.position.x !== before.position.x || node.position.y !== before.position.y ||
            node.width !== before.width || node.height !== before.height) ids.add(node.id);
    });
    return { geometry: nodeGeometry(next, ids), moves };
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

function fitChildren(children: CanvasCardNode[], bounds: VaultNodeGeometry, start?: CanvasCardNode) {
    const dx = start ? start.position.x - bounds.x : 0;
    const dy = start ? start.position.y - bounds.y : 0;
    bounds.width = Math.max(bounds.width, ...children.map(child => child.width! + 2 * FRAME_PAD));
    bounds.height = Math.max(bounds.height, ...children.map(child => child.height! + FRAME_TOP + FRAME_PAD));
    const items = children.map(child => ({
        x: Math.max(FRAME_PAD, Math.min(child.position.x + dx, bounds.width - FRAME_PAD - child.width!)),
        y: Math.max(FRAME_TOP, Math.min(child.position.y + dy, bounds.height - FRAME_PAD - child.height!)),
        width: child.width!, height: child.height!,
    }));
    const moved = (i: number) => items[i].x !== children[i].position.x + dx || items[i].y !== children[i].position.y + dy;
    const order = items.map((_, i) => i).sort((a, b) => Number(moved(a)) - Number(moved(b)));
    const placed: VaultNodeGeometry[] = [];
    const blocked = new Map<number, VaultNodeGeometry>();
    for (const i of order) {
        const hit = placed.find(other => overlaps(items[i], other));
        if (hit) blocked.set(i, hit);
        else placed.push(items[i]);
    }
    for (const [i, hit] of blocked) {
        const item = items[i];
        const free = [
            { ...item, x: hit.x + hit.width + CELL }, { ...item, x: hit.x - item.width - CELL },
            { ...item, y: hit.y + hit.height + CELL }, { ...item, y: hit.y - item.height - CELL },
        ].find(rect => rect.x >= FRAME_PAD && rect.y >= FRAME_TOP && rect.x + rect.width <= bounds.width - FRAME_PAD &&
            rect.y + rect.height <= bounds.height - FRAME_PAD && !placed.some(other => overlaps(rect, other)));
        if (!free) break;
        items[i] = free;
        placed.push(free);
    }
    if (placed.length === items.length) return items.map(({ x, y }) => ({ x, y }));

    const options = [wrap(items, bounds, true), wrap(items, bounds, false)];
    if (start && bounds.width < start.width! && bounds.height < start.height!) {
        options.push(wrap(items, bounds, true, start.width), wrap(items, bounds, false, start.height));
    }
    options.sort((a, b) => a.width + a.height - b.width - b.height);
    const feasible = options.find(option => !start ||
        option.width <= Math.max(start.width!, bounds.width) && option.height <= Math.max(start.height!, bounds.height));
    if (!feasible && start) {
        bounds.width = Math.max(bounds.width, start.width!);
        bounds.height = Math.max(bounds.height, start.height!);
        const original = children.map(child => ({ ...child.position, width: child.width!, height: child.height! }));
        if (original.every((rect, i) => rect.x >= FRAME_PAD && rect.y >= FRAME_TOP &&
            rect.x + rect.width <= bounds.width - FRAME_PAD && rect.y + rect.height <= bounds.height - FRAME_PAD &&
            !original.some((other, j) => j < i && overlaps(rect, other)))) return children.map(child => child.position);
    }
    const best = feasible ?? options[0];
    bounds.width = best.width;
    bounds.height = best.height;
    return best.positions;
}

export function resizeFrame(nodes: CanvasCardNode[], id: string, target: VaultNodeGeometry): VaultGeometry {
    const frame = nodes.find(node => node.id === id)!;
    const parent = nodes.find(node => node.id === frame.parentId);
    const left = target.x !== frame.position.x, top = target.y !== frame.position.y;
    const right = frame.position.x + frame.width!, bottom = frame.position.y + frame.height!;
    const bounds = { ...target, width: Math.max(FRAME_MIN.width, target.width), height: Math.max(FRAME_MIN.height, target.height) };
    if (parent) {
        bounds.width = Math.min(bounds.width, left ? right - FRAME_PAD : parent.width! - FRAME_PAD - frame.position.x);
        bounds.height = Math.min(bounds.height, top ? bottom - FRAME_TOP : parent.height! - FRAME_PAD - frame.position.y);
    }
    const anchor = () => {
        bounds.x = left ? right - bounds.width : frame.position.x;
        bounds.y = top ? bottom - bounds.height : frame.position.y;
    };
    const requested = { ...bounds };
    bounds.width = Math.max(frame.width!, bounds.width);
    bounds.height = Math.max(frame.height!, bounds.height);
    anchor();
    for (const other of nodes) {
        if (other.id === id || other.parentId !== frame.parentId ||
            !overlaps(bounds, { ...other.position, width: other.width!, height: other.height! })) continue;
        const width = left ? right - other.position.x - other.width! - CELL : other.position.x - frame.position.x - CELL;
        const height = top ? bottom - other.position.y - other.height! - CELL : other.position.y - frame.position.y - CELL;
        if (width >= frame.width!) bounds.width = Math.min(bounds.width, width);
        else if (height >= frame.height!) bounds.height = Math.min(bounds.height, height);
        anchor();
    }
    bounds.width = Math.min(bounds.width, requested.width);
    bounds.height = Math.min(bounds.height, requested.height);
    anchor();
    const children = nodes.filter(node => node.parentId === id);
    const positions = fitChildren(children, bounds, frame);
    anchor();
    const edits: VaultGeometry = { [id]: bounds };
    children.forEach((child, i) => {
        edits[child.id] = { ...positions[i], width: child.width!, height: child.height! };
    });
    return edits;
}
