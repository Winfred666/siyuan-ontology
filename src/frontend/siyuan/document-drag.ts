const BLOCK_ID = /^\d{14}-[a-z0-9]{7}$/;

export function nodeUris(ids: readonly string[]) {
    return [...new Set(ids)].map(id => `siyuan://blocks/${id}`);
}

function writeUris(ids: readonly string[], transfer: DataTransfer) {
    const uris = nodeUris(ids);
    transfer.setData("text/plain", uris.join("\n"));
    transfer.setData("text/uri-list", uris.join("\r\n"));
}

export function dragNodeUris(ids: readonly string[], transfer: DataTransfer) {
    writeUris(ids, transfer);
    transfer.effectAllowed = "copyLink";
}

export function registerDocumentDrag(doc: Document = document) {
    const drag = (event: DragEvent) => {
        const target = event.target;
        const transfer = event.dataTransfer;
        if (event.defaultPrevented || !transfer || !(target instanceof Element) || !target.closest(".sy__file")) return;
        const documents = transfer.getData("application/siyuan-documents");
        let ids: unknown;
        if (documents) {
            try {
                const data: unknown = JSON.parse(documents);
                if (data && typeof data === "object" && "ids" in data) ids = data.ids;
            } catch { return; }
        }
        if (!Array.isArray(ids) || !ids.length || !ids.every((id): id is string => typeof id === "string" && BLOCK_ID.test(id))) return;
        writeUris(ids, transfer);
    };
    doc.addEventListener("dragstart", drag);
    return () => doc.removeEventListener("dragstart", drag);
}
