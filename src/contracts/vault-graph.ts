import type { A2UIPrefabDescriptor } from "./a2ui";

/** Required prefabs cannot be disabled or uninstalled. */
export type BuiltinPrefabMetadata = {
    id: "document";
    label: string;
    required: true;
    enabled: true;
} | {
    id: "git_cms" | "fleet_stats" | "file_explorer";
    label: string;
    required: false;
    enabled: boolean;
};

/** Node IDs are opaque; native URI handling belongs to the adapter. */
export interface VaultNode {
    id: string;
    label: string;
    nodeType?: string;
    /** False for view-only nodes; omitted means document-backed. Gates document open/copy, not view tabs. */
    hasDocument?: boolean;
    parentId?: string;
    prefab?: A2UIPrefabDescriptor;
}

export interface VaultEdge {
    id: string;
    source: string;
    target: string;
}

export interface VaultNodeGeometry {
    x: number;
    y: number;
    width: number;
    height: number;
}

export type VaultGeometry = Partial<Record<string, VaultNodeGeometry>>;

export interface VaultGraph {
    nodes: VaultNode[];
    edges: VaultEdge[];
    /** Nodes without saved geometry are laid out by the consumer. */
    geometry: VaultGeometry;
}

export type PrefabRenderMode = "card" | "tab";

export interface WebViewProps {
    url: string;
    interactive?: boolean;
}

export interface VaultGraphPort {
    readGraph(): Promise<VaultGraph>;
    /** Merge geometry updates by node ID without changing vault content. */
    saveGeometry(updates: VaultGeometry): Promise<void>;
    /** Notify when vault data changes; return listener cleanup. */
    subscribe(listener: () => void): () => void;
    openNode(id: string): void;
    openInTab(id: string): void;
    /** Copy the native URI without exposing it to the consumer. */
    copyNodeUri(id: string): Promise<void>;
}
