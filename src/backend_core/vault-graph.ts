import type { VaultGeometry, VaultGraph } from "../contracts/vault-graph";
import { validGeometry } from "./geometry";

export function createGraphStore(readVaultIndex: () => Promise<VaultGraph>, saveGeometry: (updates: VaultGeometry) => Promise<void>) {
    const geometry: VaultGeometry = {};
    let index: Promise<VaultGraph> | undefined;
    let writes = Promise.resolve();
    return {
        invalidate() { index = undefined; },
        async readGraph() {
            const graph = await (index ??= readVaultIndex());
            return { ...graph, geometry: { ...graph.geometry, ...geometry } };
        },
        saveGeometry(updates: VaultGeometry) {
            Object.assign(geometry, Object.fromEntries(Object.entries(updates).filter(([, value]) => validGeometry(value))));
            const saved = writes.then(async () => {
                const graph = await (index ??= readVaultIndex());
                for (const [id, next] of Object.entries({ ...geometry })) {
                    if (!next) continue;
                    const current = graph.geometry[id];
                    if (!current || current.x !== next.x || current.y !== next.y || current.width !== next.width || current.height !== next.height) {
                        await saveGeometry({ [id]: next });
                        graph.geometry[id] = next;
                    }
                    if (geometry[id] === next) delete geometry[id];
                }
            });
            writes = saved.catch(() => {});
            return saved;
        },
    };
}
