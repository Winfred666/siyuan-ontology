import { Plugin, showMessage } from "siyuan";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";
import { createPrefabSettings } from "./prefab-settings";
import { createNativeSettings } from "./settings";

export default class OntologyCanvasPlugin extends Plugin {
    private canvas?: ReturnType<typeof registerCanvasTab>;
    private disposeMenu?: () => void;
    private prefabSettings?: ReturnType<typeof createPrefabSettings>;
    private nativeSettings?: ReturnType<typeof createNativeSettings>;

    onload() {
        this.prefabSettings = createPrefabSettings(this);
        this.nativeSettings = createNativeSettings(this.prefabSettings);
        this.setting = this.nativeSettings.setting;
        this.canvas = registerCanvasTab(this, this.prefabSettings);
        this.disposeMenu = registerDocumentMenu(this, () => showMessage("Could not complete document action.", 5000, "error"));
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
