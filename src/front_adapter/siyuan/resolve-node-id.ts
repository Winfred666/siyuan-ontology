const ID = String.raw`\d{14}-[a-z0-9]{7}`;
const FORMATS = [
    new RegExp(`siyuan://blocks/(${ID})(?=$|[/?#\\s)"'<>])`),
    new RegExp(`\\(\\((${ID})(?:\\s[^)]*)?\\)\\)`),
    new RegExp(`(?:^|[/\\\\\\s"'])(${ID})\\.sy(?=$|[\\s"'<>])`),
    new RegExp(`^(${ID})$`),
];
const CANONICAL_ID = new RegExp(`^${ID}$`);

export async function resolveNodeIdFromText(text: string): Promise<string | null> {
    const value = text.trim();
    const id = FORMATS.map(format => format.exec(value)?.[1]).find(Boolean);
    if (!id) return null;
    try {
        const response = await fetch("/api/block/getBlockInfo", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
        });
        if (!response.ok) return null;
        const result = await response.json() as { code: number; data?: { rootID?: string } };
        const rootID = result.data?.rootID;
        return result.code === 0 && typeof rootID === "string" && CANONICAL_ID.test(rootID) ? rootID : null;
    } catch { return null; }
}
