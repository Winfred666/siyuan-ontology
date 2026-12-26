import { pluginBackend } from "./backend";
import { type Plugin, showMessage } from "siyuan";
import { bindSDK } from "./sdk";
import { createLoader } from "../../frontend_core/fcomponent/loader";
import { registerOpenUIBlocks } from "./openui-block";
import { createD2Renderer, registerD2Blocks } from "./d2-block";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";
import { registerDocumentDrag } from "./document-drag";
import { createDebounceSettings } from "./debounce-settings";
import { addAgentLintSetting, createNativeSettings } from "./settings";
import { createHostCapabilities } from "./desktop";
import { registerAgentBlocks } from "./agent-blocks";
import { createSetup } from "./setup";
import { registerPendingDock } from "./pending";

import "./theme.scss";

export function activate(plugin: Plugin, sdk: typeof import("siyuan")) {
    bindSDK(sdk);
    const error = (message: string) => showMessage(message, 5000, "error");
    const controller = new AbortController();
    const { signal } = controller;
    const openUI = createLoader(() => import("./prefab-bundle").then(module => module.loadOpenUI(signal, error)));

    const debounceSettings = createDebounceSettings(plugin);
    void debounceSettings.loaded.catch(reason => error(String(reason)));
    plugin.setting = createNativeSettings(debounceSettings);
    addAgentLintSetting(plugin);
    const setup = createSetup(plugin);
    const disposeDrag = registerDocumentDrag();
    const canvas = registerCanvasTab(plugin, {
        ...createHostCapabilities(pluginBackend(plugin)), openUI, d2: createD2Renderer(signal),
    });
    const { host, openLink, openInTab } = canvas;
    const pending = registerPendingDock(plugin, openLink);
    const disposeAgentBlocks = registerAgentBlocks(plugin, openLink, pending);
    registerOpenUIBlocks(plugin, host, openInTab);
    const disposeD2Blocks = registerD2Blocks(plugin, { host, openInTab });
    const disposeMenu = registerDocumentMenu(plugin, () => error("Could not complete document action."));

    return {
        firstRun: setup.firstRun,
        dispose() {
            controller.abort();
            pending.dispose();
            setup.dispose();
            disposeD2Blocks();
            disposeAgentBlocks();
            disposeDrag();
            disposeMenu();
            canvas.dispose();
        },
    };
}
