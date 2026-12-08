export interface DirEntry {
    name: string;
    path: string;
    directory: boolean;
}

export interface HostCapabilities {
    readonly readDir: (path: string) => Promise<DirEntry[]>;
    readonly openPath: (path: string) => Promise<string>;
    readonly readDocument: (id: string) => Promise<string | null>;
    readonly getNodeState: (nodeId: string) => Promise<Record<string, unknown> | null>;
    readonly setNodeState: (nodeId: string, state: Record<string, unknown> | null) => Promise<void>;
}
