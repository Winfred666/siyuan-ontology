import { type ComponentType } from "react";
import type { BuiltinPrefabMetadata, PrefabRenderMode, VaultGraphPort, VaultNode, WebViewProps } from "../../contracts/vault-graph";
import { A2UICard } from "./a2ui-card";
import { CardHeader } from "./card-header";
import { GitCmsCard } from "./git-cms";
import { FleetStatsCard } from "./fleet-stats";
import { FileExplorerCard } from "./file-explorer";
import { DEFAULT_BUILTIN_PREFABS } from "./prefab-manager";
import type { PrefabBindings } from "./prefab-io";
import "./prefabs.scss";

export type PrefabActions = Pick<VaultGraphPort, "openNode" | "openInTab" | "copyNodeUri">;

export interface PrefabProps {
    node: VaultNode;
    mode: PrefabRenderMode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    interactive?: boolean;
    bindings?: PrefabBindings;
}

function DefaultVaultCard({ node, mode, actions }: PrefabProps) {
    return <div className="okf-vault-card"><CardHeader node={node} mode={mode} actions={actions} view={false} /></div>;
}

function BuiltinCard({ node, mode, actions, bindings }: PrefabProps) {
    return <div className="okf-builtin-card">
        <CardHeader node={node} mode={mode} actions={actions} view />
        <div className={`okf-builtin-body${mode === "tab" ? " nodrag nopan nowheel" : ""}`}>
            {node.nodeType === "git_cms" ? <GitCmsCard nodeId={node.id} mode={mode} io={bindings?.git} />
                : node.nodeType === "file_explorer" ? <FileExplorerCard mode={mode} io={bindings?.files} />
                    : <FleetStatsCard nodeId={node.id} mode={mode} io={bindings?.fleet} />}
        </div>
    </div>;
}

export const PrefabRegistry: Readonly<Record<string, ComponentType<PrefabProps>>> = {
    a2ui: A2UICard, git_cms: BuiltinCard, fleet_stats: BuiltinCard, file_explorer: BuiltinCard,
};

function prefabType(node: VaultNode, prefabs: readonly BuiltinPrefabMetadata[]): string {
    if (node.nodeType && node.nodeType !== "a2ui" && Object.prototype.hasOwnProperty.call(PrefabRegistry, node.nodeType)) {
        return prefabs.some(prefab => prefab.id === node.nodeType && prefab.enabled) ? node.nodeType : "document";
    }
    return node.prefab?.type === "a2ui" ? "a2ui" : "document";
}

export function canOpenPrefabView(node: VaultNode, prefabs: readonly BuiltinPrefabMetadata[] = DEFAULT_BUILTIN_PREFABS): boolean {
    return prefabType(node, prefabs) !== "document";
}

export function Prefab(props: PrefabProps) {
    const type = prefabType(props.node, props.bindings?.prefabs ?? DEFAULT_BUILTIN_PREFABS);
    const Component = PrefabRegistry[type] ?? DefaultVaultCard;
    return <Component key={`${props.node.id}:${type}`} {...props} />;
}
