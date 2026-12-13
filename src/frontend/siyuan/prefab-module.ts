import { withElevation } from "./elevation";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import * as langCore from "@openuidev/lang-core";
import * as openui from "@openuidev/react-lang";
import * as zod from "zod/v4";
import * as recharts from "recharts";
import * as runtimeHost from "../../frontend_core/fcomponent/runtime-host";
import * as environment from "../../frontend_core/fcomponent/openui-environment";
import * as documentIcon from "../../frontend_core/fcomponent/document-icon";
import * as lucide from "lucide-react";
import * as contextMenu from "@base-ui/react/context-menu";
import * as tooltip from "@base-ui/react/tooltip";
import { D2 } from "@d2lang/d2";
import { Tree } from "react-arborist";
import * as codeMirror from "@uiw/react-codemirror";
import * as language from "@codemirror/language";
import * as highlight from "@lezer/highlight";
import * as merge from "@codemirror/merge";
import * as css from "@codemirror/lang-css";
import * as javascript from "@codemirror/lang-javascript";
import * as json from "@codemirror/lang-json";
import * as markdown from "@codemirror/lang-markdown";
import * as python from "@codemirror/lang-python";
import * as yaml from "@codemirror/lang-yaml";

export interface PrefabModule {
    default: openui.DefinedComponent | openui.DefinedAction;
    onAction?: (event: Parameters<NonNullable<openui.RendererProps["onAction"]>>[0]) => string | void | Promise<string | void>;
    dispose?: () => void;
    compact?: boolean;
    css?: string;
}

const dependencies: Record<string, unknown> = {
    "lucide-react": lucide, "@base-ui/react/context-menu": contextMenu, "@base-ui/react/tooltip": tooltip,
    "@uiw/react-codemirror": { ...codeMirror, __esModule: true }, "@codemirror/language": language,
    "@lezer/highlight": highlight, "@codemirror/merge": merge,
    "@codemirror/lang-css": css, "@codemirror/lang-javascript": javascript, "@codemirror/lang-json": json,
    "@codemirror/lang-markdown": markdown, "@codemirror/lang-python": python, "@codemirror/lang-yaml": yaml,
    react: React, "react/jsx-runtime": jsxRuntime, "react-dom": ReactDOM, "react-dom/client": ReactDOMClient,
    "@openuidev/lang-core": langCore, "@openuidev/react-lang": openui, zod, "zod/v4": zod, recharts,
    "../frontend_core/fcomponent/runtime-host": runtimeHost,
    "../frontend_core/fcomponent/openui-environment": environment,
    "../frontend_core/fcomponent/document-icon": documentIcon,
};

for (const [name, module] of Object.entries({ "runtime-host": runtimeHost, "openui-environment": environment, "document-icon": documentIcon })) {
    for (const prefix of ["./", "@/frontend_core/fcomponent/", "src/frontend_core/fcomponent/"]) dependencies[prefix + name] = module;
}

function useTriggerAction(): ReturnType<typeof openui.useTriggerAction> {
    const trigger = openui.useTriggerAction();
    return (message, form, action) => {
        if (action && "type" in action && action.type === "Exec" && action.params?.elevate === true) {
            return trigger(message, form, { steps: [{ type: "custom_action", name: "Exec", params: action.params }] });
        }
        return trigger(message, form, action);
    };
}

export function createPrefabLoader(compiled: Record<string, string>) {
    const cache = new Map<string, { exports: unknown }>();
    function load(name: string): unknown {
        if (Object.prototype.hasOwnProperty.call(dependencies, name)) return dependencies[name];
        const path = name.replace(/^\.\//, "").replace(/\.tsx?$/, ".cjs");
        const file = Object.prototype.hasOwnProperty.call(compiled, path) ? path : `${path}.cjs`;
        const cached = cache.get(file);
        if (cached) return cached.exports;
        if (!Object.prototype.hasOwnProperty.call(compiled, file)) throw new Error(`Prefab module not found: ${name}`);
        const module = { exports: {} as unknown };
        cache.set(file, module);
        try {
            if (file.endsWith(".css")) upsertStyle(file, compiled[file]);
            else {
                new Function("require", "module", "exports", compiled[file])((id: string) => {
                    if (file === "Button.cjs" && id === "@openuidev/react-lang") return { ...openui, useTriggerAction };
                    if (file === "Diagram.cjs" && id === "@d2lang/d2") return { D2 };
                    if (file === "explorer-tree.cjs" && id === "react-arborist") return { Tree };
                    if (!id.startsWith("./") && !Object.prototype.hasOwnProperty.call(dependencies, id)) throw new Error(`Unsupported prefab dependency: ${id}`);
                    return load(id);
                }, module, module.exports);
                module.exports = withElevation(file, module.exports);
                const css = (module.exports as { css?: string } | null)?.css;
                if (typeof css === "string") upsertStyle(file, css);
            }
        } catch (error) {
            cache.delete(file);
            throw error;
        }
        return module.exports;
    }
    return (name: string) => load(name) as PrefabModule;
}

function upsertStyle(file: string, css: string) {
    const id = `ontology-prefab:${file}`;
    const style = document.getElementById(id) ?? document.createElement("style");
    style.id = id;
    style.textContent = css;
    if (!style.isConnected) document.head.append(style);
}
