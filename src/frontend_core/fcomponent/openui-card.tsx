import type { OpenUIError } from "@openuidev/react-lang";
import { OpenUIRenderer } from "./openui-library";
import { Loader } from "./loader";
import type { OpenUIRuntime } from "./runtime-host";
import { useCallback, useMemo, useRef, useState } from "react";
import type { PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { ViewError } from "./view-error";
import { useNodeState } from "./use-node-state";
import "./openui.scss";

type ContentProps = Pick<PrefabProps, "node" | "mode" | "interactive" | "host"> & { writable?: boolean };

export function OpenUIContent(props: ContentProps) {
    return <Loader name="OpenUI" resource={props.host.openUI}>
        {runtime => <PersistentContent key={props.node.prefab?.blockId ?? props.node.id} {...props} runtime={runtime} />}
    </Loader>;
}

function PersistentContent({ node, mode, host, interactive = mode === "tab", writable = true, runtime }: ContentProps & { runtime: OpenUIRuntime }) {
    const { toolsForSource } = runtime;
    const { onAction } = host;
    const enabled = interactive && writable;
    const source = node.prefab?.source ?? "";
    const toolProvider = useMemo(() => enabled ? toolsForSource?.(source) : undefined, [enabled, toolsForSource, source]);
    const state = useNodeState(node.prefab?.blockId ?? node.id, host, writable);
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
        {state.initial ? <OpenUIRenderer key={session.key} host={host} runtime={runtime} toolProvider={toolProvider} response={source}
            initialState={session.initial} onStateUpdate={enabled ? update : undefined} onError={onError} onAction={interactive ? onAction : undefined} />
            : !state.error && <div role="status">Loading saved state…</div>}
    </div>;
}

export function OpenUICard(props: PrefabProps) {
    return <div className="ontology-openui-card">
        {props.mode !== "tab" && <CardHeader node={props.node} mode={props.mode} actions={props.actions} homeFrame={props.homeFrame} />}
        <OpenUIContent {...props} />
    </div>;
}
