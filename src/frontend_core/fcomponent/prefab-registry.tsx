import type { VaultGraphPort } from "../fgeneral/canvas";
import type { HostProps } from "./runtime-host";
import { type ComponentType } from "react";
import type { VaultNode } from "../../contracts/vault-graph";
import { D2Diagram } from "./d2-diagram";
import { OpenUICard } from "./openui-card";
import { CardHeader } from "./card-header";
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

export function canOpenCardView(node: VaultNode) {
    return !!(node.d2 || node.prefab);
}

export function Prefab(props: PrefabProps) {
    const { node, mode, actions, homeFrame, host, interactive } = props;
    if (node.d2) return <div className="ontology-vault-card">
        {mode !== "tab" && <CardHeader node={node} mode={mode} actions={actions} homeFrame={homeFrame} view />}
        <D2Diagram source={node.d2.source} openLink={host.openLink} interactive={interactive} />
    </div>;
    const Component = node.prefab ? OpenUICard : DefaultVaultCard;
    return <Component key={`${props.node.id}:${props.node.prefab?.type ?? "document"}`} {...props} />;
}

export type PrefabRenderMode = "card" | "tab";
