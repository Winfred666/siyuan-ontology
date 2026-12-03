import { Plugin } from "siyuan";
import { registerCanvasTab } from "./tab";

export default class OntologyCanvasPlugin extends Plugin {
    private canvas?: ReturnType<typeof registerCanvasTab>;

    onload() {
        this.canvas = registerCanvasTab(this);
    }

    onunload() {
        this.canvas?.dispose();
    }
}

import "./theme.scss";
