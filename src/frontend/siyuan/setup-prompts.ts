export const instructionMarker = "<!-- siyuan-ontology:cli-mcp -->";

export const siyuanInstructions = "Read with SiYuan. Write only through Ontology. Before structural changes, read `index` and follow `meta/`.";

export function setupInstructions(content: string) {
    const marked = instructionMarker + "\n" + siyuanInstructions;
    const paragraph = new RegExp("(^|\\n\\n)" + instructionMarker + "\\n[^\\n]*(?:\\n(?!\\n)[^\\n]*)*", "g");
    let found = false;
    const updated = content.replace(paragraph, (_paragraph, separator: string) => {
        if (found) return "";
        found = true;
        return separator + marked;
    });
    return found ? updated : marked + (content ? "\n\n" + content : "");
}

export function agentHandoff(endpoint: string) {
    return `Connect to ${endpoint} using Streamable HTTP and Authorization: Token <existing SiYuan API token> (Settings > About > API token). Use the plugin's registered tools and supply your real conversation/issue URI as agent_uri for mutations.
Replace only the plugin-owned marked paragraph in your persistent host/workspace system prompt; preserve all other text:

${instructionMarker}
${siyuanInstructions}`;
}
