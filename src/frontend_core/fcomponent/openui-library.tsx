import type { HostCapabilities } from "../../contracts/host-capabilities";
import type { VaultNode } from "../../contracts/vault-graph";
import { DocumentIconRenderer } from "./document-icon";

export function openuiIconView(node: VaultNode, _host: HostCapabilities) {
    if (node.prefab?.type !== "openui") return undefined;
    return <DocumentIconRenderer.Consumer>
        {Icon => <Icon icon={node.icon} className="ontology-document-icon" size={40} />}
    </DocumentIconRenderer.Consumer>;
}
