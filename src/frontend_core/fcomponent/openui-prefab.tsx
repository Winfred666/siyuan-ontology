import { Renderer, useRenderNode, type OpenUIError, type RendererProps } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import type { OpenUiUri } from "../fgeneral/openui-uri";
import "./openui.scss";

function StructuredPrefab({ prefabName, props }: Pick<OpenUiUri, "prefabName" | "props">) {
    return useRenderNode()({ type: "element", typeName: prefabName, props, partial: false });
}

export function OpenUIPrefab({ prefabName, props, onAction, onError }: Pick<OpenUiUri, "prefabName" | "props"> & {
    onAction: RendererProps["onAction"];
    onError: (errors: OpenUIError[]) => void;
}) {
    return <div className="ontology-openui-content nodrag nopan nowheel">
        <Renderer library={openuiLibrary} response={null} onAction={onAction} onError={onError}>
            <StructuredPrefab prefabName={prefabName} props={props} />
        </Renderer>
    </div>;
}
