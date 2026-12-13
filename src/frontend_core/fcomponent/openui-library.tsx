import { Renderer, type RendererProps } from "@openuidev/react-lang";
import { RuntimeHostProvider, type HostProps } from "./runtime-host";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import type { VaultNode } from "../../contracts/vault-graph";
import { DocumentIconRenderer } from "./document-icon";

export function OpenUIRenderer({ host, ...props }: HostProps & Omit<RendererProps, "library">) {
    return <RuntimeHostProvider host={host}>
        <Renderer library={host.library} {...props} />
    </RuntimeHostProvider>;
}

export function openuiIconView(node: VaultNode, _host: HostCapabilities) {
    if (node.prefab?.type !== "openui") return undefined;
    return <DocumentIconRenderer.Consumer>
        {Icon => <Icon icon={node.icon} className="ontology-document-icon" size={40} />}
    </DocumentIconRenderer.Consumer>;
}
