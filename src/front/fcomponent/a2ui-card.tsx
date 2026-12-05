import { useMemo, type CSSProperties, type ReactNode } from "react";
import { renderA2UIIcon } from "./a2ui-icon";
import { CommandButton, commandResultBinding, readCommandAction, readCommandArgs } from "./a2ui-command";
import catalog from "./a2ui-catalog.json";
import type { A2UIValue } from "../../contracts/a2ui";
import type { PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { booleanValue, dataAt, evaluate, modelPath, readA2UISurfaces, textValue, type A2UISurface } from "./a2ui-model";

import { hydrateDataModel, mergeNodeState } from "./a2ui-state-model";
import { useNodeState } from "./use-node-state";
import { BoundControl } from "./a2ui-controls";
import { A2UIError } from "./a2ui-error";
import { GitCmsCard } from "./git-cms";
import { FileExplorer } from "./file-explorer";
import { readFileExplorerLocation } from "./file-explorer-model";
import { FleetStatsCard } from "./fleet-stats";
import "./a2ui.scss";
import "./builtin-prefabs.scss";

const BASIC_CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
const alignment: Record<string, string> = { start: "flex-start", end: "flex-end", center: "center", stretch: "stretch",
    spaceAround: "space-around", spaceBetween: "space-between", spaceEvenly: "space-evenly" };

function SurfaceView({ surface, model, write, WebPortal, interactive, host, mode }: PrefabProps & {
    surface: A2UISurface; model: A2UIValue; write: (path: string, value: A2UIValue) => void;
}) {
    const render = (id: string, ancestors: Set<string>, scopePath = ""): ReactNode => {
        try {
            const data = dataAt(model, scopePath);
            if (data === undefined) throw new Error(`Missing template scope: ${scopePath}`);
            if (ancestors.has(id)) throw new Error(`Cyclic component reference: ${id}`);
            const component = surface.components.get(id);
            if (!component) throw new Error(`Missing component: ${id}`);
            const branch = new Set([...ancestors, id]);
            const catalogId = component["@catalogId"] ?? surface.catalogId ?? BASIC_CATALOG;
            const style: CSSProperties = typeof component.weight === "number" ? { flexGrow: component.weight, flexBasis: 0 } : {};
            let content: ReactNode;
            if (component.component === "WebView" && catalogId === catalog.catalogId) {
                content = <div className={`okf-a2ui-webview${interactive ? " nodrag nopan nowheel" : ""}`} style={style}>
                    <WebPortal url={textValue(component.url, model, data)} interactive={interactive} />
                </div>;
            } else if ((component.component === "CommandRun" && catalogId === catalog.catalogId) ||
                (component.component === "Button" && catalogId === BASIC_CATALOG)) {
                const commandRun = component.component === "CommandRun";
                if (!commandRun && typeof component.child !== "string") throw new Error("Button needs a child component ID.");
                const binding = commandResultBinding(component, model, scopePath);
                content = <div data-command-id={id} style={style}>
                    <CommandButton host={host} interactive={interactive} result={binding.value}
                        action={commandRun ? readCommandArgs(component, model, data) : readCommandAction(component.action, model, data, surface.catalogId)}
                        disabled={commandRun && booleanValue(component.disabled ?? false, model, data)}
                        onResult={result => write(binding.path, { ...result })}>
                        {commandRun ? textValue(component.label ?? "Run command", model, data) : render(component.child as string, branch, scopePath)}
                    </CommandButton>
                </div>;
            } else if (component.component === "Git" && catalogId === catalog.catalogId) {
                content = <div style={style} inert={!interactive}><GitCmsCard host={host} mode={mode}
                    runtime={component.runtime === undefined ? undefined : textValue(component.runtime, model, data)}
                    cwd={textValue(component.cwd, model, data)} /></div>;
            } else if (component.component === "FileExplorer" && catalogId === catalog.catalogId) {
                content = <div style={style} inert={!interactive}><FileExplorer host={host} {...readFileExplorerLocation({
                    runtime: textValue(component.runtime, model, data), cwd: textValue(component.cwd, model, data),
                    path: component.path === undefined ? "." : textValue(component.path, model, data),
                    selectedFile: evaluate(component.selectedFile ?? null, model, data), lines: evaluate(component.lines ?? null, model, data),
                })} /></div>;
            } else if (component.component === "FleetStats" && catalogId === catalog.catalogId) {
                content = <div style={style} inert={!interactive}><FleetStatsCard host={host} mode={mode}
                    runtime={component.runtime === undefined ? undefined : textValue(component.runtime, model, data)}
                    machine={textValue(component.machine, model, data)} /></div>;
            } else if (catalogId !== BASIC_CATALOG) throw new Error(`Unsupported catalog/component: ${String(catalogId)}/${component.component}`);
            else if (["TextField", "CheckBox", "ChoicePicker", "Slider"].includes(component.component)) {
                content = <div style={style}><BoundControl component={component} data={model} scopePath={scopePath} interactive={interactive} write={write} /></div>;
            } else if (component.component === "Text") {
                content = <div className={`okf-a2ui-text${component.variant === "caption" ? " okf-a2ui-caption" : ""}`} style={style}>
                    {textValue(component.text, model, data)}
                </div>;
            } else if (component.component === "Icon") {
                const name = evaluate(component.name, model, data);
                content = <span title={typeof name === "string" ? name : undefined} style={style}>{renderA2UIIcon(name)}</span>;
            } else if (component.component === "Card") {
                if (typeof component.child !== "string") throw new Error("Card needs a child component ID.");
                content = <div className="okf-a2ui-panel" style={style}>{render(component.child, branch, scopePath)}</div>;
            } else if (component.component === "Row" || component.component === "Column") {
                const children = component.children;
                let nodes: ReactNode[];
                if (Array.isArray(children) && children.every(child => typeof child === "string")) {
                    nodes = children.map(child => render(child as string, branch, scopePath));
                } else if (children && typeof children === "object" && "componentId" in children && "path" in children &&
                    typeof children.componentId === "string" && typeof children.path === "string") {
                    const path = modelPath(children.path, scopePath);
                    const items = dataAt(model, path);
                    if (!Array.isArray(items)) throw new Error("Child template path must resolve to an array.");
                    const template = children.componentId;
                    nodes = items.map((_, index) => <div className="okf-a2ui-item" key={index}>{render(template, branch, `${path === "/" ? "" : path}/${index}`)}</div>);
                } else throw new Error("Layout needs child IDs or a child template.");
                content = <div className={`okf-a2ui-layout okf-a2ui-${component.component.toLowerCase()}`} style={{ ...style,
                    justifyContent: alignment[String(component.justify)] ?? "flex-start",
                    alignItems: alignment[String(component.align)] ?? "stretch" }}>{nodes}</div>;
            } else throw new Error(`Unsupported component: ${component.component}`);
            return <div key={id} className="okf-a2ui-component" style={{ display: "contents" }}>{content}</div>;
        } catch (error) { return <A2UIError key={id} error={error} />; }
    };
    return <form className="okf-a2ui-surface" onSubmit={event => event.preventDefault()}>{render("root", new Set())}</form>;
}

function PersistentCard({ surfaces, ...props }: PrefabProps & { surfaces: A2UISurface[] }) {
    const state = useNodeState(props.node.id, props.host.getNodeState, props.host.setNodeState);
    const interactive = props.interactive ?? props.mode === "tab";
    return <>
        <div className="okf-a2ui-state-actions nodrag nopan nowheel">
            <button type="button" disabled={!interactive || state.resetting} onClick={() => { void state.reset(); }}>Reset</button>
        </div>
        {state.error && <A2UIError error={state.error} />}
        {state.value === null
            ? state.error ? <button type="button" onClick={() => { void state.retry(); }}>Retry loading saved state</button>
                : <div role="status">{state.resetting ? "Resetting saved state…" : "Loading saved state…"}</div>
            : surfaces.map(surface => <SurfaceView key={surface.id} {...props} surface={surface}
                model={mergeNodeState(surface.data, state.value ?? {})} write={(path, value) => state.write(path, value, surface.data)} interactive={interactive} />)}
    </>;
}

export function A2UICard(props: PrefabProps) {
    const { node, mode, actions } = props;
    const payload = node.prefab?.payload ?? "";
    const result = useMemo(() => {
        try { return { surfaces: readA2UISurfaces(payload).map(surface => ({ ...surface, data: hydrateDataModel(surface.data) })) }; }
        catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
    }, [payload]);
    return <div className="okf-a2ui-card">
        <CardHeader node={node} mode={mode} actions={actions} />
        <div className="okf-a2ui-content">
            {result.error ? <A2UIError error={result.error} /> : result.surfaces &&
                <PersistentCard key={`${node.id}:${JSON.stringify(payload)}`} {...props} surfaces={result.surfaces} />}
        </div>
    </div>;
}
