export type VaultNode = {
    id: string;
    label: string;
    icon?: string;
    nodeType?: string;
    hasDocument?: boolean;
    parentId?: string;
} & (
    | { prefab?: { type: "openui"; source: string; blockId: string }; d2?: never }
    | { prefab?: never; d2?: { blockId: string; source: string } }
);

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
