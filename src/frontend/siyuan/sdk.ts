type SDK = typeof import("siyuan") & { openDocTreeMenu?: unknown };

export let { Dialog, Menu, Protyle, Setting, fetchSyncPost, getActiveTab, getAllModels, getAllTabs, getFrontend,
    openDocTreeMenu, openInputDialog, openMobileFileById, openTab, showMessage } = {} as SDK;

export function bindSDK(sdk: SDK) {
    ({ Dialog, Menu, Protyle, Setting, fetchSyncPost, getActiveTab, getAllModels, getAllTabs, getFrontend,
        openDocTreeMenu, openInputDialog, openMobileFileById, openTab, showMessage } = sdk);
}
