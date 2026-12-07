import { pluginBackend } from "./backend";
import { createNativePrefabs } from "./prefabs";
import { getPrefabLibraries, subscribePrefabLibraries } from "../../frontend_core/fcomponent/prefab-library";
import { Plugin, showMessage } from "siyuan";
import { registerOpenUIBlocks } from "./openui-block";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";
import { registerDocumentDrag } from "./document-drag";
import { createDebounceSettings } from "./debounce-settings";
import { createNativeSettings } from "./settings";
import { createHostCapabilities } from "./desktop";

export default class OntologyCanvasPlugin extends Plugin {
    private canvas?: ReturnType<typeof registerCanvasTab>;
    private disposeMenu?: () => void;
    private disposeDrag?: () => void;
    private disposePrefabs?: () => void;

    prefabs?: ReturnType<typeof createNativePrefabs>;

    async onload() {
        const error = (message: string) => showMessage(message, 5000, "error");
        const backend = pluginBackend(this);
        const debounceSettings = createDebounceSettings(this);
        void debounceSettings.loaded.catch(reason => error(String(reason)));
        this.prefabs = createNativePrefabs(this);
        const host = createHostCapabilities(this.prefabs.exec, backend);
        this.setting = createNativeSettings(debounceSettings, this.prefabs);
        await this.prefabs.loaded.catch(reason => error(String(reason)));
        const style = document.createElement("style");
        const updateStyle = () => { style.textContent = getPrefabLibraries().css; };
        updateStyle(); document.head.append(style);
        const unsubscribe = subscribePrefabLibraries(updateStyle);
        this.disposePrefabs = () => { unsubscribe(); style.remove(); };
        this.canvas = registerCanvasTab(this, host);
        registerOpenUIBlocks(this, host, this.canvas.openInTab);
        this.disposeMenu = registerDocumentMenu(this, () => error("Could not complete document action."));
        this.disposeDrag = registerDocumentDrag();
    }

    onunload() {
        this.disposePrefabs?.();
        this.disposePrefabs = undefined;
        this.disposeDrag?.();
        this.disposeDrag = undefined;
        this.disposeMenu?.();
        this.disposeMenu = undefined;
        this.canvas?.dispose();
        this.canvas = undefined;
    }
}

import "./theme.scss";
