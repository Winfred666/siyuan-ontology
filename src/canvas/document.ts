/** JSON Canvas 1.0. Keep extension fields when editing geometry or text. */
export interface CanvasNode extends Record<string, unknown> {
    id: string;
    type: "text" | "file" | "link" | "group";
    x: number;
    y: number;
    width: number;
    height: number;
    text?: string;
    file?: string;
    url?: string;
    label?: string;
    color?: string;
}
export interface CanvasEdge extends Record<string, unknown> {
    id: string;
    fromNode: string;
    toNode: string;
    fromSide?: string;
    toSide?: string;
    fromEnd?: string;
    toEnd?: string;
    label?: string;
    color?: string;
}
export interface CanvasDocument extends Record<string, unknown> {
    nodes: CanvasNode[];
    edges: CanvasEdge[];
}
const record = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);

export function parseCanvas(value: unknown): CanvasDocument {
    if (!record(value)) throw new Error("Expected a JSON Canvas object.");
    const nodes = value.nodes === undefined ? [] : value.nodes, edges = value.edges === undefined ? [] : value.edges;
    if (!Array.isArray(nodes) || !Array.isArray(edges)) throw new Error("Canvas nodes and edges must be arrays.");
    const ids = new Set<string>();
    for (const node of nodes) {
        if (!record(node) || typeof node.id !== "string" || !node.id || ids.has(node.id) ||
            !["text", "file", "link", "group"].includes(String(node.type)) ||
            ![node.x, node.y, node.width, node.height].every(Number.isInteger) ||
            Number(node.width) <= 0 || Number(node.height) <= 0) throw new Error("Invalid or duplicate canvas node.");
        const payload = { text: "text", file: "file", link: "url" }[String(node.type)];
        if (payload && typeof node[payload] !== "string") throw new Error(`Node ${node.id} is missing ${payload}.`);
        ids.add(node.id);
    }
    const edgeIds = new Set<string>();
    for (const edge of edges) {
        if (!record(edge) || typeof edge.id !== "string" || !edge.id || edgeIds.has(edge.id) ||
            !ids.has(String(edge.fromNode)) || !ids.has(String(edge.toNode))) throw new Error("Invalid or duplicate canvas edge.");
        edgeIds.add(edge.id);
    }
    return { ...value, nodes, edges } as CanvasDocument;
}

export function canvasPath(path: string): string {
    path = path.trim();
    if (!/^\/data\/(?:[^/\\]+\/)*[^/\\]+\.canvas$/.test(path) ||
        path.slice(1).split("/").some(part => part === "." || part === "..")) {
        throw new Error("Use a workspace path such as /data/storage/okf-brain.canvas.");
    }
    return path;
}
