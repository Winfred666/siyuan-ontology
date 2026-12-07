import type { PluginBackend } from "../../backend/siyuan/backend";
const ID = String.raw`\d{14}-[a-z0-9]{7}`;
const FORMATS = [
    new RegExp(`siyuan://blocks/(${ID})(?=$|[/?#\\s)"'<>])`),
    new RegExp(`\\(\\((${ID})(?:\\s[^)]*)?\\)\\)`),
    new RegExp(`(?:^|[/\\\\\\s"'])(${ID})\\.sy(?=$|[\\s"'<>])`),
    new RegExp(`^(${ID})$`),
];
const CANONICAL_ID = new RegExp(`^${ID}$`);

export async function resolveNodeIdFromText(backend: Pick<PluginBackend, "locateDocument">, text: string): Promise<string | null> {
    const value = text.trim();
    const id = FORMATS.map(format => format.exec(value)?.[1]).find(Boolean);
    if (!id) return null;
    try {
        const { rootID } = await backend.locateDocument(id);
        return typeof rootID === "string" && CANONICAL_ID.test(rootID) ? rootID : null;
    } catch { return null; }
}
