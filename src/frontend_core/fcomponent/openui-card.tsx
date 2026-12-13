import { Renderer, type OpenUIError, type RendererProps } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { useCallback, useMemo, useRef, useState } from "react";
import type { PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { ViewError } from "./view-error";
import { useNodeState } from "./use-node-state";
import type { HostCapabilities } from "../../contracts/host-capabilities";
import "./openui.scss";

export interface OpenUIHost extends HostCapabilities {
    readonly toolsForSource?: (source: string) => RendererProps["toolProvider"];
    readonly onAction?: RendererProps["onAction"];
}

type ContentProps = Pick<PrefabProps, "node" | "mode" | "interactive"> & { host: OpenUIHost };

export function OpenUIContent(props: ContentProps) {
    return <PersistentContent key={props.node.prefab?.blockId ?? props.node.id} {...props} />;
}

function PersistentContent({ node, mode, host, interactive = mode === "tab" }: ContentProps) {
    const { onAction, toolsForSource } = host;
    const source = node.prefab?.source ?? "";
    const toolProvider = useMemo(() => interactive ? toolsForSource?.(source) : undefined, [interactive, toolsForSource, source]);
    const state = useNodeState(node.prefab?.blockId ?? node.id, host);
    const latest = useRef<Record<string, unknown> | undefined>(undefined);
    const update = useCallback((snapshot: Record<string, unknown>) => {
        latest.current = snapshot;
        state.update(snapshot);
    }, [state.update]);
    const session = useMemo(() => ({
        key: Object.keys(toolProvider ?? {}).join(","),
        initial: latest.current ?? state.initial,
    }), [toolProvider, state.initial]);
    const [errors, setErrors] = useState<OpenUIError[]>([]);
    const onError = useCallback((next: OpenUIError[]) => setErrors(next), []);
    return <div className="ontology-openui-content nodrag nopan nowheel" inert={!interactive}>
        {state.error && <ViewError error={state.error} />}
        {errors.map((error, index) => <ViewError key={index} error={error.message} />)}
        {state.initial ? <Renderer key={session.key} library={openuiLibrary} toolProvider={toolProvider} response={source}
            initialState={session.initial} onStateUpdate={interactive ? update : undefined} onError={onError} onAction={interactive ? onAction : undefined} />
            : !state.error && <div role="status">Loading saved state…</div>}
    </div>;
}

export function OpenUICard(props: PrefabProps) {
    return <div className="ontology-openui-card">
        {props.mode !== "tab" && <CardHeader node={props.node} mode={props.mode} actions={props.actions} homeFrame={props.homeFrame} />}
        <OpenUIContent {...props} />
    </div>;
}
