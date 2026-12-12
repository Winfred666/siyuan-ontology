import { parseExpression, split, tokenize, type ASTNode } from "@openuidev/lang-core";

const DISPLAY_LIMIT = 40;
const LABEL_LIMIT = 24;

function label(arg: ASTNode | undefined, field: string, limit = LABEL_LIMIT) {
    if (arg?.k !== "Str") return;
    const text = arg.v;
    const multiline = /[\r\n]/.test(text);
    if (!multiline && /^(?:[a-z][\w+.-]*:\S+|[~.]*[/\\].+|\S+[/\\]\S+|_\w+|[a-z0-9]+(?:[-_.][a-z0-9]+)+)$/i.test(text)) return;
    if (multiline || [...text].length > limit) throw new Error(`OpenUI ${field}: use one line of at most ${limit} characters.`);
}

function inspect(node: ASTNode) {
    if (node.k === "Arr") return node.els.forEach(inspect);
    if (node.k !== "Comp" || node.name === "Query" || node.name === "Mutation") return;
    const [first, second] = node.args;
    switch (node.name) {
        case "Text": label(first, "Text.text", DISPLAY_LIMIT); break;
        case "Button": label(first, "Button.label"); break;
        case "Input": label(second, "Input.label"); break;
        default: node.args.forEach(inspect);
    }
}

export function lintOpenUIBlocks(markdown: string) {
    const lines = markdown.split(/\r\n?|\n/);
    for (let i = 0; i < lines.length; i++) {
        const opening = /^ {0,3}(`{3,}|~{3,}|;;;)(.*)$/.exec(lines[i]);
        if (!opening) continue;
        const [, fence, info] = opening;
        if (fence[0] === "`" && info.includes("`")) continue;
        const start = i + 1;
        while (++i < lines.length) {
            const closing = /^ {0,3}(`{3,}|~{3,}|;;;)[ \t]*$/.exec(lines[i]);
            if (closing?.[1].startsWith(fence)) break;
        }
        if (!["openui", "ontology/openui"].includes(info.trim())) continue;
        const tokens = tokenize(lines.slice(start, i).join("\n"));
        const statements = split(tokens);
        if (!statements.length) inspect(parseExpression(tokens));
        for (const statement of statements) inspect(parseExpression(statement.tokens));
    }
}
