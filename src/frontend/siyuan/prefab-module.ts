import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as openui from "@openuidev/react-lang";
import * as zod from "zod/v4";
import type { HostCapabilities } from "../../contracts/host-capabilities";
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
    react: React, "react/jsx-runtime": jsxRuntime, "@openuidev/react-lang": openui, zod, "zod/v4": zod,
    "./runtime-host": runtimeHost, "./openui-environment": environment, "./document-icon": documentIcon,
};

export function loadPrefabModule(source: string): PrefabModule {
    const module = { exports: {} as PrefabModule };
    new Function("require", "module", "exports", source)((name: string) => {
        if (!(name in dependencies)) throw new Error(`Unsupported module dependency: ${name}`);
        return dependencies[name];
    }, module, module.exports);
    return module.exports;
}
