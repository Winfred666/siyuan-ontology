import { type ComponentType } from "react";
import type { PrefabRenderMode, VaultGraphPort, VaultNode, WebViewProps } from "../../contracts/vault-graph";
import { A2UICard } from "./a2ui-card";
import { CardHeader } from "./card-header";
import "./prefabs.scss";

export type PrefabActions = Pick<VaultGraphPort, "openNode" | "openInTab">;

export interface PrefabProps {
    node: VaultNode;
    mode: PrefabRenderMode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    interactive?: boolean;
}

function DefaultVaultCard({ node, mode, actions }: PrefabProps) {
    return <div className="okf-vault-card"><CardHeader node={node} mode={mode} actions={actions} /></div>;
}

export const PrefabRegistry: Readonly<Record<string, ComponentType<PrefabProps>>> = { a2ui: A2UICard };

export function Prefab(props: PrefabProps) {
    const Component = props.node.prefab && Object.prototype.hasOwnProperty.call(PrefabRegistry, props.node.prefab.type)
        ? PrefabRegistry[props.node.prefab.type] : DefaultVaultCard;
    return <Component {...props} />;
}
