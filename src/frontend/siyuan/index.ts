import openuiStyles from "@openuidev/react-ui/components.css?raw";
import { pluginBackend } from "./backend";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { createHttpProvider } from "./openui-http";
import { loadOpenUI } from "./prefab-bundle";
import { Plugin, showMessage } from "siyuan";
import { registerOpenUIBlocks } from "./openui-block";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";
import { registerDocumentDrag } from "./document-drag";
import { createDebounceSettings } from "./debounce-settings";
import { addAgentLintSetting, createNativeSettings } from "./settings";
import { createHostCapabilities } from "./desktop";
import { registerOpenUiUriTabs } from "./openui-uri";
import { registerAgentBlocks } from "./agent-blocks";
import { createSetup } from "./setup";
import { registerPendingCapabilities } from "./pending-capabilities";
import { registerPendingDock } from "./pending";

export default class OntologyCanvasPlugin extends Plugin {
    private bundle?: AbortController;
    private readonly openuiStyle = document.createElement("style");
    private setup?: ReturnType<typeof createSetup>;
    private canvas?: ReturnType<typeof registerCanvasTab>;
    private disposeMenu?: () => void;
    private disposeDrag?: () => void;
    private disposeAgentBlocks?: () => void;
    private disposePending?: () => void;
    private uriTabs?: ReturnType<typeof registerOpenUiUriTabs>;

    async onload() {
        const error = (message: string) => showMessage(message, 5000, "error");
        this.bundle = new AbortController();
        const { signal } = this.bundle;
        const { library, frontCss } = await loadOpenUI(signal).catch(reason => {
            if (!signal.aborted) error(`Could not load OpenUI bundle: ${String(reason)}`);
            return { library: openuiLibrary, frontCss: "" };
        });
        if (signal.aborted) return;
        const debounceSettings = createDebounceSettings(this);
        void debounceSettings.loaded.catch(reason => error(String(reason)));
        this.setting = createNativeSettings(debounceSettings);
        addAgentLintSetting(this);
        this.setup = createSetup(this);
        this.disposeDrag = registerDocumentDrag();
        const styles = openuiStyles.replace(/:root(?:\[data-openui-theme=dark\]|:not\(\[data-openui-theme=light\]\))/g, ":where([data-theme-mode=dark] :scope)")
            .replace(/:root/g, ":where(:scope)");
        this.openuiStyle.textContent = `@scope (.ontology-root, body > [class^="openui-"], [data-radix-popper-content-wrapper] > [class^="openui-"]) { ${styles} }\n${frontCss}`;
        document.head.append(this.openuiStyle);
        const backend = pluginBackend(this);
        registerPendingCapabilities(this);
        this.disposePending = registerPendingDock(this);
        const runtime = { ...createHostCapabilities(backend), library };
        this.uriTabs = registerOpenUiUriTabs(this, runtime);
        const host = Object.freeze({ ...runtime, toolsForSource: createHttpProvider(library), onAction: this.uriTabs.onAction });
        this.disposeAgentBlocks = registerAgentBlocks(this, this.uriTabs.openOpenUiUri);
        this.canvas = registerCanvasTab(this, host);
        registerOpenUIBlocks(this, host, this.canvas.openInTab);
        this.disposeMenu = registerDocumentMenu(this, () => error("Could not complete document action."));
    }

    async onLayoutReady() {
        await this.setup?.firstRun();
    }

    onunload() {
        this.bundle?.abort();
        this.openuiStyle.remove();
        this.disposePending?.();
        this.disposePending = undefined;
        this.setup?.dispose();
        this.setup = undefined;
        this.disposeAgentBlocks?.();
        this.disposeAgentBlocks = undefined;
        this.uriTabs?.dispose();
        this.uriTabs = undefined;
        this.disposeDrag?.();
        this.disposeDrag = undefined;
        this.disposeMenu?.();
        this.disposeMenu = undefined;
        this.canvas?.dispose();
        this.canvas = undefined;
    }
}

import "./theme.scss";
