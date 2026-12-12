import { Renderer, useRenderNode, type OpenUIError } from "@openuidev/react-lang";
import type { OpenUiUri } from "../fgeneral/openui-uri";
import { RuntimeHostProvider, type HostProps } from "./runtime-host";
import { OpenUIEnvironment } from "./openui-environment";
import { usePrefabLibraries } from "./prefab-library";
import "./openui.scss";

function StructuredPrefab({ prefabName, props }: Pick<OpenUiUri, "prefabName" | "props">) {
    return useRenderNode()({ type: "element", typeName: prefabName, props, partial: false });
}

export function OpenUIPrefab({ prefabName, props, host, onError }: HostProps & Pick<OpenUiUri, "prefabName" | "props"> & {
    onError: (errors: OpenUIError[]) => void;
}) {
    const { library, onAction } = usePrefabLibraries();
    return <RuntimeHostProvider host={host}>
        <OpenUIEnvironment value={{ mode: "tab", interactive: true }}>
            <div className="ontology-openui-content nodrag nopan nowheel">
                <Renderer library={library} response={null} onAction={onAction} onError={onError}>
                    <StructuredPrefab prefabName={prefabName} props={props} />
                </Renderer>
            </div>
        </OpenUIEnvironment>
    </RuntimeHostProvider>;
}
