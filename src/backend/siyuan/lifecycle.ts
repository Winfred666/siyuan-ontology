import type { ISiyuan } from "siyuan/kernel";
import { CaptureService } from "./capture-service";

export function registerKernel(api: ISiyuan) {
    const captures = new CaptureService(api);
    api.plugin.lifecycle.onload = () => captures.start();
    api.plugin.lifecycle.onunload = () => captures.stop();
}
