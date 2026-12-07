import type { Plugin } from "siyuan";
import type { PluginBackend } from "../../backend/siyuan/backend";

export function pluginBackend(plugin: Pick<Plugin, "kernel">): PluginBackend {
    return plugin.kernel.rpc.call as unknown as PluginBackend;
}
