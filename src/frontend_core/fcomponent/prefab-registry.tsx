import type { VaultGraphPort } from "../fgeneral/canvas";
import type { HostProps } from "./runtime-host";
import { type ComponentType, type ReactNode } from "react";
import type { VaultNode } from "../../contracts/vault-graph";
import { OpenUICard } from "./openui-card";
import { openuiIconView } from "./openui-library";
import { CardHeader } from "./card-header";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import "./prefabs.scss";

export type PrefabActions = Pick<VaultGraphPort, "openNode" | "openInTab">;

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
    return <div className="ontology-vault-card">
        <CardHeader node={node} mode={mode} actions={actions} view={false} homeFrame={homeFrame} />
        {node.hasDocument !== false && <div className="ontology-document-body nodrag nopan"
            onFocusCapture={event => event.currentTarget.classList.add("nowheel")}
            onBlurCapture={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove("nowheel");
            }}>
            <DocumentEditor nodeId={node.id} interactive={interactive} />
        </div>}
    </div>;
}

export function canOpenPrefabView(node: VaultNode): boolean {
    return node.prefab?.type === "openui";
}

export function prefabIconView(node: VaultNode, host: HostCapabilities): ReactNode {
    return canOpenPrefabView(node) ? openuiIconView(node, host) : undefined;
}

export function Prefab(props: PrefabProps) {
    const Component = canOpenPrefabView(props.node) ? OpenUICard : DefaultVaultCard;
    return <Component key={`${props.node.id}:${props.node.prefab?.type ?? "document"}`} {...props} />;
}

export type PrefabRenderMode = "card" | "tab";

export interface WebViewProps {
    url: string;
    interactive?: boolean;
}
