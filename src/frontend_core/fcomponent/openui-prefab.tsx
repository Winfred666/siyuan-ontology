import { useRenderNode, type OpenUIError, type RendererProps } from "@openuidev/react-lang";
import { OpenUIRenderer } from "./openui-library";
import type { HostProps } from "./runtime-host";
import type { OpenUiUri } from "../fgeneral/openui-uri";
import "./openui.scss";

function StructuredPrefab({ prefabName, props }: Pick<OpenUiUri, "prefabName" | "props">) {
    return useRenderNode()({ type: "element", typeName: prefabName, props, partial: false });
}

export function OpenUIPrefab({ host, prefabName, props, onAction, onError }: HostProps & Pick<OpenUiUri, "prefabName" | "props"> & {
    onAction: RendererProps["onAction"];
    onError: (errors: OpenUIError[]) => void;
}) {
    return <div className="ontology-openui-content nodrag nopan nowheel">
        <OpenUIRenderer host={host} response={null} onAction={onAction} onError={onError}>
            <StructuredPrefab prefabName={prefabName} props={props} />
        </OpenUIRenderer>
    </div>;
}
