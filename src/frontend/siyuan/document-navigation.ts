import type { PluginBackend } from "../../backend/siyuan/backend";
import { getAllModels } from "siyuan";

export async function revealDocument(backend: Pick<PluginBackend, "locateDocument">, id: string, isActive = () => true): Promise<void> {
    if (!isActive()) return;
    const { box, path } = await backend.locateDocument(id);
    if (!isActive()) return;
    if (!box || !path) throw new Error("Could not locate document.");
    await Promise.all(getAllModels().files.map(files => files.selectItem(box, path)));
}
