import { Plugin, showMessage } from "siyuan";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";

export default class OntologyCanvasPlugin extends Plugin {
    private canvas?: ReturnType<typeof registerCanvasTab>;
    private disposeMenu?: () => void;

    onload() {
        this.canvas = registerCanvasTab(this);
        this.disposeMenu = registerDocumentMenu(this, () => showMessage("Could not copy document links.", 5000, "error"));
    }

    onunload() {
        this.disposeMenu?.();
        this.disposeMenu = undefined;
        this.canvas?.dispose();
        this.canvas = undefined;
    }
}

import "./theme.scss";
