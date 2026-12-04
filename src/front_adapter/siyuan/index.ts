import { Plugin, showMessage } from "siyuan";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";
import { createPrefabSettings } from "./prefab-settings";
import { createDebounceSettings } from "./debounce-settings";
import { createNativeSettings } from "./settings";
import { createHostCapabilities } from "./host-capabilities";

export default class OntologyCanvasPlugin extends Plugin {
    private canvas?: ReturnType<typeof registerCanvasTab>;
    private disposeMenu?: () => void;
    private prefabSettings?: ReturnType<typeof createPrefabSettings>;
    private nativeSettings?: ReturnType<typeof createNativeSettings>;

    onload() {
        const error = (message: string) => showMessage(message, 5000, "error");
        const host = createHostCapabilities(this.name, error);
        this.prefabSettings = createPrefabSettings(this);
        const debounceSettings = createDebounceSettings(this);
        void debounceSettings.loaded.catch(reason => error(String(reason)));
        this.nativeSettings = createNativeSettings(this.prefabSettings, debounceSettings);
        this.setting = this.nativeSettings.setting;
        this.canvas = registerCanvasTab(this, this.prefabSettings, host);
        this.disposeMenu = registerDocumentMenu(this, () => error("Could not complete document action."));
    }

    onunload() {
        this.disposeMenu?.();
        this.disposeMenu = undefined;
        this.canvas?.dispose();
        this.canvas = undefined;
        this.nativeSettings?.dispose();
        this.nativeSettings = undefined;
        this.prefabSettings?.dispose();
        this.prefabSettings = undefined;
    }
}

import "./theme.scss";
