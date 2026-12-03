import { useState, type ComponentType } from "react";
import type { PrefabRenderMode, VaultGraphPort, VaultNode, WebViewProps } from "../../contracts/vault-graph";
import "./prefabs.scss";

export type PrefabActions = Pick<VaultGraphPort, "openNode" | "openInTab" | "copyNodeUri">;

export interface PrefabProps {
    node: VaultNode;
    mode: PrefabRenderMode;
    actions: PrefabActions;
    WebPortal: ComponentType<WebViewProps>;
    interactive?: boolean;
}

export function CardActions({ node, mode, actions }: Pick<PrefabProps, "node" | "mode" | "actions">) {
    const [error, setError] = useState("");
    return <span className="okf-card-actions nodrag nopan" onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}>
        <button type="button" className="okf-canvas-link" onClick={() => actions.openNode(node.id)}>Open document</button>
        {mode === "card" && <button type="button" className="okf-canvas-link" onClick={() => actions.openInTab(node.id)}>Open as Tab</button>}
        <button type="button" className="okf-canvas-link" onClick={() => {
            void actions.copyNodeUri(node.id).then(() => setError(""), reason =>
                setError(reason instanceof Error ? reason.message : String(reason)));
        }}>Copy URI</button>
        {error && <span role="alert">{error}</span>}
    </span>;
}

function DefaultVaultCard({ node, mode, actions }: PrefabProps) {
    return <div className="okf-vault-card"><strong>{node.label}</strong><CardActions node={node} mode={mode} actions={actions} /></div>;
}

function HttpCard({ node, mode, actions, WebPortal, interactive = mode === "tab" }: PrefabProps) {
    const url = typeof node.props?.url === "string" ? node.props.url : "";
    return <div className="okf-http-card">
        <header className="okf-http-header">
            <strong title={node.label}>{node.label}</strong><span title={url}>{url || "No URL"}</span>
            <CardActions node={node} mode={mode} actions={actions} />
        </header>
        <div className={`okf-http-content${interactive ? " nodrag nopan nowheel" : ""}`}>
            {url ? <WebPortal url={url} interactive={interactive} /> : <span>No URL configured.</span>}
        </div>
    </div>;
}

export const PrefabRegistry: Readonly<Record<string, ComponentType<PrefabProps>>> = { http: HttpCard };

export function Prefab(props: PrefabProps) {
    const Component = props.node.prefab && Object.prototype.hasOwnProperty.call(PrefabRegistry, props.node.prefab)
        ? PrefabRegistry[props.node.prefab] : DefaultVaultCard;
    return <Component {...props} />;
}
