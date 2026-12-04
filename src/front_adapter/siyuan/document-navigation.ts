import { getAllModels } from "siyuan";

export async function revealDocument(id: string, isActive = () => true): Promise<void> {
    if (!isActive()) return;
    const response = await fetch("/api/block/getBlockInfo", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
    });
    if (!response.ok) throw new Error(`Could not locate document (HTTP ${response.status}).`);
    const result = await response.json() as { code: number; msg?: string; data?: { box?: string; path?: string } };
    if (!isActive()) return;
    const { box, path } = result.data ?? {};
    if (result.code !== 0 || !box || !path) throw new Error(result.msg || "Could not locate document.");
    await Promise.all(getAllModels().files.map(files => files.selectItem(box, path)));
}
