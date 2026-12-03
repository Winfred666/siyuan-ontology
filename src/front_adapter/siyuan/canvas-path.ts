export function canvasPath(path: string): string {
    path = path.trim();
    if (!/^\/data\/(?:[^/\\]+\/)*[^/\\]+\.canvas$/.test(path) ||
        path.slice(1).split("/").some(part => part === "." || part === "..")) {
        throw new Error("Use a workspace path such as /data/storage/okf-brain.canvas.");
    }
    return path;
}
