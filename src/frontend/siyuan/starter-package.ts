import { setupRequest } from "./setup-api";

const ARCHIVE = "knowledge-base.sy.zip";

export async function readStarterResource(signal: AbortSignal): Promise<Blob | null> {
    const response = await fetch(`/plugins/ontology/starter/${ARCHIVE}`, { signal, credentials: "same-origin" });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Could not read starter resource.");
    const archive = await response.blob();
    const signature = new Uint8Array(await archive.slice(0, 4).arrayBuffer());
    return signature.join(",") === "80,75,3,4" ? archive : null;
}

export async function findStarterPackage(notebook: string, signal: AbortSignal): Promise<string | undefined> {
    if (!/^\d{14}-[a-z0-9]{7}$/.test(notebook)) throw new Error("Select an existing notebook.");
    await setupRequest("/api/sqlite/flushTransaction", {}, signal);
    const rows = await setupRequest<{ id: string }[]>("/api/query/sql", { stmt:
        `SELECT b.id FROM blocks b JOIN attributes a ON a.block_id = b.id WHERE b.box = '${notebook}' AND b.type = 'd' AND a.name = 'custom-ontology-starter' AND a.value = '1'`,
    }, signal);
    if (rows.length > 1) throw new Error("Multiple starter packages found. Open the one you want from the document tree.");
    return rows[0]?.id;
}

export async function installStarterPackage(notebook: string, archive: Blob, signal: AbortSignal): Promise<string> {
    const existing = await findStarterPackage(notebook, signal);
    if (existing) return existing;
    signal.throwIfAborted();
    const form = new FormData();
    form.append("file", archive, ARCHIVE);
    form.append("notebook", notebook);
    form.append("toPath", "/");
    const response = await fetch("/api/import/importSY", { method: "POST", credentials: "same-origin", body: form });
    const result = await response.json() as { code: number; msg: string };
    if (!response.ok || result.code !== 0) throw new Error(result.msg || "Starter package import failed.");
    const id = await findStarterPackage(notebook, signal);
    if (!id) throw new Error("Starter index not found after import. Check the document tree before retrying.");
    return id;
}
