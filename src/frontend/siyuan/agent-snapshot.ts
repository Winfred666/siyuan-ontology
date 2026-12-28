export const BATCH_ID = "custom-ontology-batch-id";
export const BEFORE_AGENT = "custom-ontology-before-agent";
export const CLEAR_REVIEW = { [BATCH_ID]: "", [BEFORE_AGENT]: "", "custom-ontology-before-agent-uri": "" };
export const REVIEW_ATTRIBUTES = Object.keys(CLEAR_REVIEW);
export const NEW_BLOCK = "__NEW__";

export function deletedLabel(before: string) {
    const text = before.replace(/[\u200b\u2060]/g, "").replace(/\s+/g, " ").trim();
    if (!text) return "Empty block is deleted";
    const prefix = [...text.split(" ").slice(0, 3).join(" ")].slice(0, 16).join("").trimEnd();
    return `“${prefix}${prefix.length < text.length ? "…" : ""}” is deleted`;
}

export function deletedEditable(block: Element, before: string) {
    if (!before || before === NEW_BLOCK || block.getAttribute("data-type") !== "NodeParagraph") return null;
    const editable = block.querySelector(":scope > [contenteditable]");
    return editable && !(editable.textContent ?? "").replace(/[\u200b\u2060]/g, "")
        && !editable.querySelector("img,iframe,video,audio,input,svg,[data-type]") ? editable : null;
}
