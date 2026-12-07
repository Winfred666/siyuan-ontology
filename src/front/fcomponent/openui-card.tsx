import { Renderer, type OpenUIError } from "@openuidev/react-lang";
import { useCallback, useState } from "react";
import type { PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { ViewError } from "./view-error";
import { useNodeState } from "./use-node-state";
import { RuntimeHostProvider } from "./runtime-host";
import { OpenUIEnvironment } from "./openui-environment";
import { usePrefabLibraries } from "./prefab-library";
import "./openui.scss";
import "./builtin-prefabs.scss";
import "./runtime-prefabs.scss";


type ContentProps = Pick<PrefabProps, "node" | "mode" | "host" | "WebPortal" | "interactive">;

export function OpenUIContent(props: ContentProps) {
    return <PersistentContent key={props.node.prefab?.blockId ?? props.node.id} {...props} />;
}

function PersistentContent({ node, mode, host, WebPortal, interactive = mode === "tab" }: ContentProps) {
    const { library, onAction } = usePrefabLibraries();
    const state = useNodeState(node.prefab?.blockId ?? node.id, host);
    const [errors, setErrors] = useState<OpenUIError[]>([]);
    const onError = useCallback((next: OpenUIError[]) => setErrors(next), []);
    return <RuntimeHostProvider host={host}>
        <OpenUIEnvironment value={{ WebPortal, mode, interactive }}>
            <div className="okf-openui-content nodrag nopan nowheel" inert={!interactive}>
                {state.error && <ViewError error={state.error} />}
                {errors.map((error, index) => <ViewError key={index} error={error.message} />)}
                {state.initial ? <Renderer library={library} response={node.prefab?.source ?? ""}
                    initialState={state.initial} onStateUpdate={interactive ? state.update : undefined} onError={onError} onAction={interactive ? onAction : undefined} />
                    : !state.error && <div role="status">Loading saved state…</div>}
            </div>
        </OpenUIEnvironment>
    </RuntimeHostProvider>;
}

export function OpenUICard(props: PrefabProps) {
    return <div className="okf-openui-card">
        {props.mode !== "tab" && <CardHeader node={props.node} mode={props.mode} actions={props.actions} homeFrame={props.homeFrame} />}
        <OpenUIContent {...props} />
    </div>;
}
