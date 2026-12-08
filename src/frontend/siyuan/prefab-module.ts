import type { HostCapabilities } from "../../contracts/host-capabilities";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as jsxRuntime from "react/jsx-runtime";
import * as openui from "@openuidev/react-lang";
import * as zod from "zod/v4";
import * as runtimeHost from "../../frontend_core/fcomponent/runtime-host";
import * as environment from "../../frontend_core/fcomponent/openui-environment";
import * as documentIcon from "../../frontend_core/fcomponent/document-icon";

export interface PrefabModule {
    default: openui.DefinedComponent | openui.DefinedAction;
    onAction?: (event: Parameters<NonNullable<openui.RendererProps["onAction"]>>[0], host: HostCapabilities) => string | void | Promise<string | void>;
    compact?: boolean;
    css?: string;
}

const dependencies: Record<string, unknown> = {
    react: React, "react/jsx-runtime": jsxRuntime, "react-dom": ReactDOM, "react-dom/client": ReactDOMClient, "@openuidev/react-lang": openui, zod, "zod/v4": zod,
    "../frontend_core/fcomponent/runtime-host": runtimeHost,
    "../frontend_core/fcomponent/openui-environment": environment,
    "../frontend_core/fcomponent/document-icon": documentIcon,
};

for (const [name, module] of Object.entries({ "runtime-host": runtimeHost, "openui-environment": environment, "document-icon": documentIcon })) {
    for (const prefix of ["./", "@/frontend_core/fcomponent/", "src/frontend_core/fcomponent/"]) dependencies[prefix + name] = module;
}

let importMapInstalled = false;

export function installNativeHostImports() {
    if (importMapInstalled) return;
    const host = globalThis as typeof globalThis & { __ontologyFrontendHost?: Record<string, unknown> };
    host.__ontologyFrontendHost = dependencies;
    const imports = Object.fromEntries(["react", "react/jsx-runtime", "react-dom", "react-dom/client"].map(name => {
        const module = dependencies[name] as Record<string, unknown>;
        const names = Object.keys(module).filter(key => key !== "default" && key !== "__esModule");
        const code = `const host = globalThis.__ontologyFrontendHost[${JSON.stringify(name)}];
export default host.default ?? host;
`
            + names.map((key, index) => `const value${index} = host[${JSON.stringify(key)}]; export { value${index} as ${JSON.stringify(key)} };`).join("\n");
        return [name, `data:text/javascript;charset=utf-8,${encodeURIComponent(code)}`];
    }));
    const script = document.createElement("script");
    script.type = "importmap";
    script.textContent = JSON.stringify({ imports });
    document.head.append(script);
    importMapInstalled = true;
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
                    if (!id.startsWith("./") && !Object.prototype.hasOwnProperty.call(dependencies, id)) throw new Error(`Unsupported prefab dependency: ${id}`);
                    return load(id);
                }, module, module.exports);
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
