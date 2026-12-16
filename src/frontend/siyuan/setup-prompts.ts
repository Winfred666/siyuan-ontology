export const instructionMarker = "<!-- siyuan-ontology:cli-mcp -->";

export const siyuanInstructions = "Write nothing to SiYuan by default. Read /index and relevant /meta. Search notes and Pending. Never overwrite Pending. Skip known subjects unless the conclusion changed. Ignore extra details. No Git links, files, commands, tests, logs or raw scores. Use separate canonical notes: entity, protocol, issue (decision, evidence and cost). One sentence per type under 200 characters. Verify links. Use Ontology write_batch for notes and attr for user attributes. Verify results. Never alter provenance or review.";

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

export function prefabHandoff(origin: string, folder: string) {
    const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
    const project = folder.startsWith("/") ? folder : "./" + folder;
    return `(project=${quote(project)} &&
  mkdir "$project" && cd "$project" &&
  curl -fsSL https://github.com/Winfred666/siyuan-ontology/archive/refs/heads/main.tar.gz |
  tar -xz --strip-components=3 siyuan-ontology-main/templates/prefab-starter &&
  pnpm install &&
  PREFAB_BASE_URL=${quote(origin + "/plugin/private/ontology")} \\
  PREFAB_SOURCE_URI="$(node -p 'require("node:url").pathToFileURL(process.cwd()).href')" \\
  pnpm run deploy)`;
}
