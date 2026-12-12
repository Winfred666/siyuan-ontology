import { openuiLibrary } from "@openuidev/react-ui/genui-lib";

export const instructionMarker = "<!-- siyuan-ontology:cli-mcp -->";

const standardComponents = Object.values(openuiLibrary.components)
    .map(({ name, props }) => `${name}(${Object.keys(props.shape).join(", ")})`).join("; ");

export const siyuanInstructions = "Read with SiYuan. Write only through Ontology. Before structural changes, read `index` and follow `meta/`.\n"
    + "For ;;;ontology/openui blocks use @openuidev/react-ui with positional arguments. Discover additional components and actions via the prefab tool (list/read).\n"
    + standardComponents;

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
