import type { BuiltinPrefabMetadata } from "../../contracts/vault-graph";

export interface GitFile {
    path: string;
    status: string;
    staged: boolean;
}

export interface GitSnapshot {
    branch: string;
    files: readonly GitFile[];
    commits?: readonly { hash: string; message: string }[];
}

export interface GitCmsIO {
    read(nodeId: string, signal: AbortSignal): Promise<GitSnapshot>;
    diff?(nodeId: string, file: GitFile, signal: AbortSignal): Promise<string>;
    stage?(nodeId: string, file: GitFile): Promise<void>;
    unstage?(nodeId: string, file: GitFile): Promise<void>;
    commit?(nodeId: string, message: string): Promise<void>;
    push?(nodeId: string): Promise<void>;
    pull?(nodeId: string): Promise<void>;
}

export interface FleetPanel {
    title: string;
    value: string;
    detail?: string;
    labels?: readonly string[];
    values?: readonly (number | null)[];
}

export interface FleetSnapshot {
    machine: string;
    status: string;
    detail?: string;
    panels: readonly FleetPanel[];
}

export interface FleetStatsIO {
    read(nodeId: string, signal: AbortSignal): Promise<FleetSnapshot>;
}

export interface FileEntry {
    name: string;
    path: string;
    directory: boolean;
}

export interface FileListing {
    path: string;
    parentPath: string;
    entries: readonly FileEntry[];
}

export interface FileExplorerIO {
    read(path: string, signal: AbortSignal): Promise<FileListing>;
    open(path: string): Promise<void>;
}

export interface PrefabBindings {
    prefabs?: readonly BuiltinPrefabMetadata[];
    git?: GitCmsIO;
    fleet?: FleetStatsIO;
    files?: FileExplorerIO;
}
