const sdk = require("siyuan");

module.exports = class OntologyPlugin extends sdk.Plugin {
    onload() {
        let pending;
        const load = () => pending ??= import(uiURL).then(({ activate }) => {
            if (this.stopped) return;
            this.stopWaiting();
            this.ui = activate(this, sdk);
            if (this.layoutReady) return this.ui.firstRun();
        }, reason => {
            pending = undefined;
            if (!this.stopped) sdk.showMessage(String(reason), 5000, "error");
        });
        this.stopWaiting = () => this.eventBus.off("loaded-protyle-static", load);
        this.eventBus.on("loaded-protyle-static", load);
        this.customBlockRenders.openui = {
            render: options => {
                let closed = false;
                let dispose;
                options.element.textContent = "Loading OpenUI…";
                void load().then(() => {
                    if (closed || this.stopped) return;
                    if (this.ui) dispose = this.customBlockRenders.openui.render(options);
                    else options.element.textContent = "Could not load OpenUI. Reopen to try again.";
                });
                return () => { closed = true; dispose?.(); };
            },
        };
        return load();
    }

    onLayoutReady() {
        this.layoutReady = true;
        return this.ui?.firstRun();
    }

    onunload() {
        this.stopped = true;
        this.stopWaiting?.();
        this.ui?.dispose();
    }
};
