import type { OpenUIError, RendererProps } from "@openuidev/react-lang";
import { OpenUIRenderer } from "./openui-library";
import { Loader } from "./loader";
import type { HostProps, OpenUIRuntime } from "./runtime-host";
import type { OpenUiUri } from "../fgeneral/openui-uri";
import "./openui.scss";

function StructuredPrefab({ prefabName, props, lang }: Pick<OpenUiUri, "prefabName" | "props"> & Pick<OpenUIRuntime, "lang">) {
    return lang.useRenderNode()({ type: "element", typeName: prefabName, props, partial: false });
}

export function OpenUIPrefab({ host, prefabName, props, onAction, onError }: HostProps & Pick<OpenUiUri, "prefabName" | "props"> & {
    onAction: RendererProps["onAction"];
    onError: (errors: OpenUIError[]) => void;
}) {
    return <div className="ontology-openui-content nodrag nopan nowheel">
        <Loader name="OpenUI" resource={host.openUI}>
            {runtime => <OpenUIRenderer host={host} runtime={runtime} response={null} onAction={onAction} onError={onError}>
                <StructuredPrefab lang={runtime.lang} prefabName={prefabName} props={props} />
            </OpenUIRenderer>}
        </Loader>
    </div>;
}
