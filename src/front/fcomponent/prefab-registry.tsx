import { type ComponentType } from "react";
import type { BuiltinPrefabMetadata, PrefabRenderMode, VaultGraphPort, VaultNode, WebViewProps } from "../../contracts/vault-graph";
import { A2UIAuthor } from "./a2ui-author";
import type { A2UIAuthoring } from "./a2ui-draft";
import { CardHeader } from "./card-header";
import { GitCmsCard } from "./git-cms";
import { FleetStatsCard } from "./fleet-stats";
import { FileExplorerCard } from "./file-explorer";
import { DEFAULT_BUILTIN_PREFABS } from "./prefab-manager";
import type { HostProps } from "../../contracts/host-capabilities";
import "./prefabs.scss";

export type PrefabActions = Pick<VaultGraphPort, "openNode" | "openInTab" | "copyNodeUri"> & {
    a2ui?: A2UIAuthoring;
    finishDraft?: (draftId: string, savedId: string) => Promise<void>;
};

export interface DocumentEditorProps {
    nodeId: string;
    interactive?: boolean;
}

export interface PrefabProps extends HostProps {
    node: VaultNode;
    mode: PrefabRenderMode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    DocumentEditor: ComponentType<DocumentEditorProps>;
    interactive?: boolean;
    prefabs?: readonly BuiltinPrefabMetadata[];
}

function DefaultVaultCard({ node, mode, actions, DocumentEditor, interactive = true }: PrefabProps) {
    return <div className="okf-vault-card">
        <CardHeader node={node} mode={mode} actions={actions} view={false} />
        {node.hasDocument !== false && <div className="okf-document-body nodrag nopan nowheel">
            <DocumentEditor nodeId={node.id} interactive={interactive} />
        </div>}
    </div>;
}

function BuiltinCard({ node, mode, actions, host }: PrefabProps) {
    return <div className="okf-builtin-card">
        <CardHeader node={node} mode={mode} actions={actions} view />
        <div className={`okf-builtin-body${mode === "tab" ? " nodrag nopan nowheel" : ""}`}>
            {node.nodeType === "git_cms" ? <GitCmsCard nodeId={node.id} mode={mode} host={host} />
                : node.nodeType === "file_explorer" ? <FileExplorerCard nodeId={node.id} host={host} />
                    : <FleetStatsCard nodeId={node.id} mode={mode} host={host} />}
        </div>
    </div>;
}

export const PrefabRegistry: Record<string, ComponentType<PrefabProps>> = {
    a2ui: A2UIAuthor, git_cms: BuiltinCard, fleet_stats: BuiltinCard, file_explorer: BuiltinCard,
};

function prefabType(node: VaultNode, prefabs: readonly BuiltinPrefabMetadata[]): string {
    if (node.nodeType && node.nodeType !== "a2ui" && Object.prototype.hasOwnProperty.call(PrefabRegistry, node.nodeType)) {
        return !DEFAULT_BUILTIN_PREFABS.some(prefab => prefab.id === node.nodeType) ||
            prefabs.some(prefab => prefab.id === node.nodeType && prefab.enabled) ? node.nodeType : "document";
    }
    return node.prefab?.type === "a2ui" ? "a2ui" : "document";
}

export function canOpenPrefabView(node: VaultNode, prefabs: readonly BuiltinPrefabMetadata[] = DEFAULT_BUILTIN_PREFABS): boolean {
    return prefabType(node, prefabs) !== "document";
}

export function Prefab(props: PrefabProps) {
    const type = prefabType(props.node, props.prefabs ?? DEFAULT_BUILTIN_PREFABS);
    const Component = PrefabRegistry[type] ?? DefaultVaultCard;
    return <Component key={`${props.node.id}:${type}`} {...props} />;
}
