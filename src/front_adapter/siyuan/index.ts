import { Plugin, showMessage } from "siyuan";
import { registerCanvasTab } from "./tab";
import { registerDocumentMenu } from "./documents";
import { createDebounceSettings } from "./debounce-settings";
import { createNativeSettings } from "./settings";
import { createVaultLintSettings } from "./vault-lint-settings";
import { installVaultLintInterceptor } from "./vault-lint-interceptor";
import { createHostCapabilities } from "./host-capabilities";

export default class OntologyCanvasPlugin extends Plugin {
    private canvas?: ReturnType<typeof registerCanvasTab>;
    private disposeMenu?: () => void;
    private nativeSettings?: ReturnType<typeof createNativeSettings>;

    private lintSettings?: ReturnType<typeof createVaultLintSettings>;
    private disposeLint?: () => void;

    onload() {
        const error = (message: string) => showMessage(message, 5000, "error");
        const host = createHostCapabilities(this.name, error);
        this.lintSettings = createVaultLintSettings(this);
        this.disposeLint = installVaultLintInterceptor(this.lintSettings, (message, error) =>
            showMessage(message, 7000, error ? "error" : "info"));
        const debounceSettings = createDebounceSettings(this);
        void debounceSettings.loaded.catch(reason => error(String(reason)));
        this.nativeSettings = createNativeSettings(this.lintSettings, debounceSettings);
        this.setting = this.nativeSettings.setting;
        this.canvas = registerCanvasTab(this, host);
        this.disposeMenu = registerDocumentMenu(this, () => error("Could not complete document action."));
    }

    onunload() {
        this.disposeLint?.();
        this.disposeLint = undefined;
        this.lintSettings?.dispose();
        this.lintSettings = undefined;
        this.disposeMenu?.();
        this.disposeMenu = undefined;
        this.canvas?.dispose();
        this.canvas = undefined;
        this.nativeSettings?.dispose();
        this.nativeSettings = undefined;
    }
}

import "./theme.scss";
