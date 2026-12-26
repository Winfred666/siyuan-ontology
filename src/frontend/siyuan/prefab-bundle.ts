import openuiStyles from "@openuidev/react-ui/components.css?raw";
import { createHttpProvider } from "./openui-http";
import { createPrefabNameResolver } from "../../frontend_core/fgeneral/prefab-name";
import * as lang from "@openuidev/react-lang";
import { openuiLibrary as official } from "@openuidev/react-ui/genui-lib";
import * as react from "react";
import * as jsx from "react/jsx-runtime";
import * as dom from "react-dom";
import * as zod from "zod";
import * as v4 from "zod/v4";
import { PrefabBundle, PrefabBundlePath, PrefabFrontExternal } from "../../contracts/prefab-bundle";
import * as runtime from "../../frontend_core/fcomponent/runtime-host";

const externals = {
    react, "react/jsx-runtime": jsx, "react-dom": dom, "@openuidev/react-lang": lang,
    zod, "zod/v4": v4, "./runtime-host": runtime,
};

export async function loadOpenUI(signal: AbortSignal, error: (message: string) => void) {
    signal.throwIfAborted();
    const { library, frontCss } = await loadBundle(signal).catch(reason => {
        if (!signal.aborted) error(`Could not load OpenUI bundle: ${String(reason)}`);
        return { library: official, frontCss: "" };
    });
    signal.throwIfAborted();
    const style = document.createElement("style");
    const styles = openuiStyles.replace(/:root(?:\[data-openui-theme=dark\]|:not\(\[data-openui-theme=light\]\))/g, ":where([data-theme-mode=dark] :scope)")
        .replace(/:root/g, ":where(:scope)");
    style.textContent = `@scope (.ontology-root, body > [class^="openui-"], [data-radix-popper-content-wrapper] > [class^="openui-"]) { ${styles} }\n${frontCss}`;
    document.head.append(style);
    signal.addEventListener("abort", () => style.remove(), { once: true });
    return { lang, library, toolsForSource: createHttpProvider(library), prefabName: createPrefabNameResolver(library) };
}

async function loadBundle(signal: AbortSignal) {
    const response = await fetch(`/plugin/private/ontology${PrefabBundlePath.value}`, { cache: "no-store", redirect: "error", signal });
    if (response.status === 404) return { library: official, frontCss: "" };
    if (!response.ok) throw new Error(`GET ${PrefabBundlePath.value}: HTTP ${response.status}`);
    const { frontCjs, frontCss = "" } = PrefabBundle.parse(await response.json());
    const module = { exports: {} as Record<string, lang.DefinedComponent | lang.DefinedAction> };
    new Function("module", "exports", "require", frontCjs)(module, module.exports,
        (id: string) => externals[PrefabFrontExternal.parse(id)]);

    const add: lang.DefinedComponent[] = [];
    const override: lang.DefinedComponent[] = [];
    const actions: lang.DefinedAction[] = [];
    for (const definition of Object.values(module.exports)) {
        if ("params" in definition) actions.push(definition);
        else if (Object.hasOwn(official.components, definition.name)) override.push(definition);
        else add.push(definition);
    }
    return { library: official.extend({ components: { add, override }, actions: { add: actions } }), frontCss };
}
