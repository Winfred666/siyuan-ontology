import type { A2UIPrefabDescriptor } from "./a2ui";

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

export interface VaultNode {
    id: string;
    label: string;
    icon?: string;
    nodeType?: string;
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
    geometry: VaultGeometry;
}

export type PrefabRenderMode = "card" | "tab";

export interface WebViewProps {
    url: string;
    interactive?: boolean;
}

export interface VaultGraphPort {
    readGraph(): Promise<VaultGraph>;
    saveGeometry(updates: VaultGeometry): Promise<void>;
    subscribe(listener: () => void): () => void;
    openNode(id: string): void;
    openInTab(id: string): void;
    copyNodeUri(ids: string | readonly string[]): Promise<void>;
}
