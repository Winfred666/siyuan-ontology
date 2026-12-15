import { markdown } from "@codemirror/lang-markdown";
import { nativeText } from "./text";

const openUI = /^;;;[ \t]*(?:ontology\/)?openui[ \t]*$/;
const parser = markdown({ extensions: { defineNodes: ["OpenUI", "OpenUILine"], parseBlock: [{
    name: "OpenUI",
    endLeaf: (_, line) => openUI.test(line.text.slice(line.pos)),
    parse(cx, line) {
        if (!openUI.test(line.text.slice(line.pos))) return false;
        const start = cx.lineStart + line.pos, body = [];
        while (cx.nextLine()) {
            if (cx.depth > 1 && !line.basePos && line.text.trim()) break;
            if (line.text.slice(line.pos).trimEnd() === ";;;") {
                cx.addElement(cx.elt("OpenUI", start, cx.lineStart + line.text.length, body));
                cx.nextLine();
                return true;
            }
            body.push(cx.elt("OpenUILine", cx.lineStart + line.basePos, cx.lineStart + line.text.length));
        }
        throw new Error("Close the OpenUI block with ;;; on its own line.");
    },
}] } }).language.parser;

export function isAgentURI(value: string) {
    return /^[a-z][a-z\d+.-]*:\S+$/i.test(value) && !/^(javascript|data|vbscript):/i.test(value);
}

function checkTarget(target: string) {
    if (target.startsWith("#")) return;
    if (isAgentURI(target) && !/^https?:/i.test(target) && /^[^:]+:(?:\/\/)?[^/\\?#]/.test(target)) return;
    try { if (/^https?:\/\/[^/\\?#\s]/i.test(target) && new URL(target).hostname) return; } catch { /* Report the original destination below. */ }
    throw new Error(`Invalid Markdown link ${target}. Use a resolvable URI such as https://host/path.`);
}

function linkTarget(markdown: string, url: { from: number; to: number } | null) {
    return url && nativeText(markdown.slice(url.from, url.to).replace(/^<|>$/g, "")
        .replace(/\\([/.:?#\\])/g, "$1").replace(/&sol;/g, "/").replace(/&colon;/g, ":"));
}

export function inspectMarkdown(value: string) {
    const sources: string[] = [], linksWithoutPredicate: string[] = [];
    if (!value.includes(";;;") && !value.includes("](")) return { sources, linksWithoutPredicate };
    const markdown = value.replace(/\r\n?/g, "\n");
    parser.parse(markdown).iterate({ enter({ name, node }) {
        if (name === "Image") return false;
        if (name === "Link") {
            const target = linkTarget(markdown, node.getChild("URL"));
            if (!target) return;
            const [open, close] = node.getChildren("LinkMark");
            const label = nativeText(markdown.slice(open.to, close.from)).trimStart();
            if (label.indexOf(":") <= 0) linksWithoutPredicate.push(target);
        }
        if (name !== "OpenUI") return;
        sources.push(node.getChildren("OpenUILine").map(line => markdown.slice(line.from, line.to)).join("\n"));
        return false;
    } });
    return { sources, linksWithoutPredicate };
}

export function checkMarkdownLinks(markdown: string) {
    const definitions = new Map<string, string>();
    const references = new Set<string>();
    function label(start: number, end: number, marks: { from: number; to: number }[]) {
        let text = "";
        for (const mark of marks) {
            text += markdown.slice(start, mark.from);
            start = mark.to;
        }
        return (text + markdown.slice(start, end)).trim().replace(/\s+/g, " ").toUpperCase();
    }
    parser.parse(markdown).iterate({ enter({ name, node, from, to }) {
        if (name === "Image") return false;
        if (name !== "Link" && name !== "Autolink" && name !== "LinkReference") return;
        const target = linkTarget(markdown, node.getChild("URL"));
        const ref = node.getChild("LinkLabel");
        const key = ref && label(ref.from + 1, ref.to - 1, ref.getChildren("QuoteMark"));
        if (name === "LinkReference") {
            if (key && target !== null && !definitions.has(key)) definitions.set(key, target);
        } else if (target !== null || node.getChildren("LinkMark").length === 4) {
            checkTarget(target ?? "");
        } else {
            references.add(key || label(from + 1, (ref?.from ?? to) - 1, node.getChildren("QuoteMark")));
        }
    } });
    for (const [key, target] of definitions) if (references.has(key)) checkTarget(target);
}
