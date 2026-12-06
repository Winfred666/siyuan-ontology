import { type ComponentType } from "react";
import type { PrefabRenderMode, VaultGraphPort, VaultNode, WebViewProps } from "../../contracts/vault-graph";
import { OpenUICard } from "./openui-card";
import { CardHeader } from "./card-header";
import type { HostProps } from "../../contracts/host-capabilities";
import "./prefabs.scss";

export type PrefabActions = Pick<VaultGraphPort, "openNode" | "openInTab" | "copyNodeUri">;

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
    homeFrame?: string;
}

function DefaultVaultCard({ node, mode, actions, DocumentEditor, interactive = true, homeFrame }: PrefabProps) {
    return <div className="okf-vault-card">
        <CardHeader node={node} mode={mode} actions={actions} view={false} homeFrame={homeFrame} />
        {node.hasDocument !== false && <div className="okf-document-body nodrag nopan nowheel">
            <DocumentEditor nodeId={node.id} interactive={interactive} />
        </div>}
    </div>;
}

export function canOpenPrefabView(node: VaultNode): boolean {
    return node.prefab?.type === "openui";
}

export function Prefab(props: PrefabProps) {
    const Component = canOpenPrefabView(props.node) ? OpenUICard : DefaultVaultCard;
    return <Component key={`${props.node.id}:${props.node.prefab?.type ?? "document"}`} {...props} />;
}
