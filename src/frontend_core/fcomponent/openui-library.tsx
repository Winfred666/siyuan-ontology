import { Renderer, type ParseResult } from "@openuidev/react-lang";
import { useContext, useState, type ReactNode } from "react";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import type { VaultNode } from "../../contracts/vault-graph";
import { DocumentIconRenderer } from "./document-icon";
import { RuntimeHostProvider } from "./runtime-host";
import { OpenUIEnvironment } from "./openui-environment";

import { usePrefabLibraries } from "./prefab-library";

const ignoreErrors = () => {};

function hasCompactView(result: ParseResult | null): boolean {
    const root = result?.root;
    if (!root) return false;
    return root.typeName !== "Stack" || (Array.isArray(root.props.children) && root.props.children.length > 0);
}

function CompactOpenUI({ source, icon, host }: { source: string; icon?: string; host: HostCapabilities }) {
    const { compactLibrary } = usePrefabLibraries();
    const DocumentIcon = useContext(DocumentIconRenderer);
    const [parsed, setParsed] = useState<{ library: typeof compactLibrary; hasView: boolean }>();
    const hasView = parsed?.library === compactLibrary ? parsed.hasView : undefined;
    return <>
        {hasView !== false && <RuntimeHostProvider host={host}>
            <OpenUIEnvironment value={{ mode: "card", interactive: false, compact: true, icon }}>
                <Renderer library={compactLibrary} response={source} onError={ignoreErrors}
                    onParseResult={result => setParsed({ library: compactLibrary, hasView: hasCompactView(result) })}>
                    <Renderer.Content className="ontology-compact-content" hidden={!hasView} />
                </Renderer>
            </OpenUIEnvironment>
        </RuntimeHostProvider>}
        {hasView !== true && <DocumentIcon icon={icon} className="ontology-document-icon" size={40} />}
    </>;
}

export function openuiIconView(node: VaultNode, host: HostCapabilities): ReactNode {
    if (node.prefab?.type !== "openui") return undefined;
    return <CompactOpenUI key={node.prefab.source} source={node.prefab.source} icon={node.icon} host={host} />;
}
