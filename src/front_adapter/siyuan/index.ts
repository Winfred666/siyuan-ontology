import { Plugin, showMessage } from "siyuan";
import { registerOpenUIBlocks } from "./openui-block";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";
import { registerDocumentDrag } from "./document-drag";
import { createDebounceSettings } from "./debounce-settings";
import { createNativeSettings } from "./settings";
import { createHostCapabilities } from "./host-capabilities";

export default class OntologyCanvasPlugin extends Plugin {
    private canvas?: ReturnType<typeof registerCanvasTab>;
    private disposeMenu?: () => void;
    private disposeDrag?: () => void;

    onload() {
        const error = (message: string) => showMessage(message, 5000, "error");
        const host = createHostCapabilities(this.name, error);
        const debounceSettings = createDebounceSettings(this);
        void debounceSettings.loaded.catch(reason => error(String(reason)));
        this.setting = createNativeSettings(debounceSettings);
        this.canvas = registerCanvasTab(this, host);
        registerOpenUIBlocks(this, host, this.canvas.openInTab);
        this.disposeMenu = registerDocumentMenu(this, () => error("Could not complete document action."));
        this.disposeDrag = registerDocumentDrag();
    }

    onunload() {
        this.disposeDrag?.();
        this.disposeDrag = undefined;
        this.disposeMenu?.();
        this.disposeMenu = undefined;
        this.canvas?.dispose();
        this.canvas = undefined;
    }
}

import "./theme.scss";
