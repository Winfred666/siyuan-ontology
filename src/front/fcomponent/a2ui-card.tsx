import { useMemo, type CSSProperties, type ReactNode } from "react";
import { renderA2UIIcon } from "./a2ui-icon";
import { CommandButton, readCommandAction, readCommandArgs } from "./a2ui-command";
import catalog from "./a2ui-catalog.json";
import type { A2UIValue } from "../../contracts/a2ui";
import type { PrefabProps } from "./prefab-registry";
import { CardHeader } from "./card-header";
import { resolveData, readA2UISurfaces, type A2UISurface } from "./a2ui-model";

const BASIC_CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
const alignment: Record<string, string> = { start: "flex-start", end: "flex-end", center: "center", stretch: "stretch",
    spaceAround: "space-around", spaceBetween: "space-between", spaceEvenly: "space-evenly" };

function dynamicString(value: A2UIValue | undefined, data: A2UIValue, scope: A2UIValue): string {
    const resolved = value && typeof value === "object" && !Array.isArray(value) && "@path" in value
        ? typeof value["@path"] === "string" ? resolveData(data, value["@path"], scope) : undefined : value;
    if (typeof resolved !== "string") throw new Error("Expected a string or a string data binding.");
    return resolved;
}

function renderSurface(surface: A2UISurface, { WebPortal, interactive, host }: PrefabProps): ReactNode {
    const render = (id: string, ancestors: Set<string>, data = surface.data): ReactNode => {
        if (ancestors.has(id)) throw new Error(`Cyclic component reference: ${id}`);
        const component = surface.components.get(id);
        if (!component) throw new Error(`Missing component: ${id}`);
        const branch = new Set([...ancestors, id]);
        const catalogId = component["@catalogId"] ?? surface.catalogId ?? BASIC_CATALOG;
        const style: CSSProperties = typeof component.weight === "number" ? { flexGrow: component.weight, flexBasis: 0 } : {};
        let content: ReactNode;
        if (component.component === "WebView" && catalogId === catalog.catalogId) {
            content = <div className={`okf-a2ui-webview${interactive ? " nodrag nopan nowheel" : ""}`} style={style}>
                <WebPortal url={dynamicString(component.url, surface.data, data)} interactive={interactive} />
            </div>;
        } else if (component.component === "CommandRun" && catalogId === catalog.catalogId) {
            const action = readCommandArgs(component, surface.data, data);
            content = <div className="okf-a2ui-command" style={style}>
                <CommandButton key={JSON.stringify(action)} host={host} interactive={interactive} action={action}
                    disabled={component.disabled === true}>
                    {component.label === undefined ? "Run command" : dynamicString(component.label, surface.data, data)}
                </CommandButton>
            </div>;
        } else if (catalogId !== BASIC_CATALOG) throw new Error(`Unsupported catalog/component: ${String(catalogId)}/${component.component}`);
        else if (component.component === "Text") {
            content = <div className={`okf-a2ui-text${component.variant === "caption" ? " okf-a2ui-caption" : ""}`} style={style}>
                {dynamicString(component.text, surface.data, data)}
            </div>;
        } else if (component.component === "Icon") {
            const value = component.name;
            const name = value && typeof value === "object" && "@path" in value && typeof value["@path"] === "string"
                ? resolveData(surface.data, value["@path"], data) : value;
            content = <span title={typeof name === "string" ? name : undefined} style={style}>{renderA2UIIcon(name)}</span>;
        } else if (component.component === "Button") {
            if (typeof component.child !== "string") throw new Error("Button needs a child component ID.");
            content = <CommandButton host={host} interactive={interactive}
                action={readCommandAction(component.action, surface.data, data, surface.catalogId)}>
                {render(component.child, branch, data)}
            </CommandButton>;
        } else if (component.component === "Card") {
            if (typeof component.child !== "string") throw new Error("Card needs a child component ID.");
            content = <div className="okf-a2ui-panel" style={style}>{render(component.child, branch, data)}</div>;
        } else if (component.component === "Row" || component.component === "Column") {
            const children = component.children;
            let nodes: ReactNode[];
            if (Array.isArray(children) && children.every(child => typeof child === "string")) {
                nodes = children.map(child => render(child as string, branch, data));
            } else if (children && typeof children === "object" && "componentId" in children && "path" in children &&
                typeof children.componentId === "string" && typeof children.path === "string") {
                const items = resolveData(surface.data, children.path, data);
                if (!Array.isArray(items)) throw new Error("Child template path must resolve to an array.");
                const template = children.componentId;
                nodes = items.map((item, index) => <div className="okf-a2ui-item" key={index}>{render(template, branch, item)}</div>);
            } else throw new Error("Layout needs child IDs or a child template.");
            content = <div className={`okf-a2ui-layout okf-a2ui-${component.component.toLowerCase()}`} style={{ ...style,
                justifyContent: alignment[String(component.justify)] ?? "flex-start",
                alignItems: alignment[String(component.align)] ?? "stretch" }}>{nodes}</div>;
        } else throw new Error(`Unsupported component: ${component.component}`);
        return <div key={id} className="okf-a2ui-component" style={{ display: "contents" }}>{content}</div>;
    };
    try { return render("root", new Set()); }
    catch (error) { return <div role="alert">{error instanceof Error ? error.message : String(error)}</div>; }
}

export function A2UICard(props: PrefabProps) {
    const { node, mode, actions } = props;
    const payload = node.prefab?.payload ?? "";
    const result = useMemo(() => {
        try { return { surfaces: readA2UISurfaces(payload) }; }
        catch (error) { return { error: error instanceof Error ? error.message : String(error) }; }
    }, [payload]);
    return <div className="okf-a2ui-card">
        <CardHeader node={node} mode={mode} actions={actions} />
        <div className="okf-a2ui-content">
            {result.error ? <div role="alert">{result.error}</div> : result.surfaces?.map(surface =>
                <section className="okf-a2ui-surface" key={surface.id}>{renderSurface(surface, { ...props, interactive: props.interactive ?? mode === "tab" })}</section>)}
        </div>
    </div>;
}
