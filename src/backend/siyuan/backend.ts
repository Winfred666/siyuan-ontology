import type { ISiyuan } from "siyuan/kernel";
import type { VaultGeometry } from "../../contracts/vault-graph";
import { validGeometry } from "../../backend_core/geometry";
import { createKernelRequest } from "./api";
import { createNodeMetadata } from "./node-type";
import { createNodeState } from "./node-state";
import { pendingBatches } from "./pending-batches";
import { createVaultIndex } from "./vault-index";

export function createPluginBackend(api: ISiyuan) {
    const request = createKernelRequest(api);
    const { listPendingBatches, getPendingBatch, getPendingBaselines, getPendingLabels, decidePendingBatch } = pendingBatches(api);
    return {
        listPendingBatches, getPendingBatch, getPendingBaselines, getPendingLabels, decidePendingBatch,
        ...createNodeMetadata(request), ...createNodeState(request),
        readVaultIndex: createVaultIndex(request),
        async saveGeometry(updates: VaultGeometry) {
            for (const [id, value] of Object.entries(updates)) if (validGeometry(value)) {
                await request("/api/attr/setBlockAttrs", { id, attrs: {
                    "custom-canvas": `${value.x},${value.y},${value.width},${value.height}`,
                } });
            }
        },
        async readDocument(id: string) {
            if (!/^\d{14}-[a-z0-9]{7}$/i.test(id)) throw new Error("A native document ID is required.");
            const result = await request<{ content?: string }>("/api/export/exportMdContent", { id });
            return result?.content ?? null;
        },
        locateDocument: (id: string) => request<{ box?: string; path?: string; rootID?: string }>("/api/block/getBlockInfo", { id }),
    };
}

export type PluginBackend = ReturnType<typeof createPluginBackend>;
