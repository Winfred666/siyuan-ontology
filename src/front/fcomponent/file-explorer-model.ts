export interface FileExplorerLocation {
    runtime: string;
    cwd: string;
    path: string;
    selectedFile: string | null;
    lines: number[] | null;
}

export function readFileExplorerLocation(target: Record<string, unknown>): FileExplorerLocation {
    const { runtime, cwd, path = ".", selectedFile = null, lines = null } = target;
    if (typeof runtime !== "string" || typeof cwd !== "string") {
        throw new Error('FileExplorer requires "runtime" and "cwd".');
    }
    if (typeof path !== "string" || (selectedFile !== null && typeof selectedFile !== "string")) {
        throw new Error('Expected a string "path" and an optional string or null "selectedFile".');
    }
    if (lines !== null && (!Array.isArray(lines) || lines.length < 1 || lines.length > 2 ||
        !lines.every((line: unknown): line is number => typeof line === "number" && Number.isInteger(line) && line > 0))) {
        throw new Error('Expected "lines" to be null, [start], or [start, end] with positive integer line numbers.');
    }
    return { runtime, cwd, path, selectedFile, lines: lines as number[] | null };
}
