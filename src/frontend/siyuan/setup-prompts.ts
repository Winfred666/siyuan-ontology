export const instructionMarker = "<!-- siyuan-ontology:cli-mcp -->";

export const siyuanInstructions = "Use SiYuan as a knowledge index. Record one durable takeaway per block. Link to details; never paste logs or transcripts. In sidechat, use native tools for discovery. Over MCP, use sql.query for block Markdown and document listings, export.md for document bodies. Use native tag for workspace tags, asset.create_html for ordinary HTML and history.rollback only for explicit restore requests. Native writes and attribute edits bypass Pending. Use Ontology attr for user attributes. Never change review or provenance fields. Use Ontology write_batch for all note edits including OpenUI, even for one edit. Group related operations in one batch per logical change with a short reason and your real session or issue URI as agent_uri. Continue with the returned batch_id, same reason and agent_uri. Check each result and retry only failed operations. Leave review to the user in Pending. Document moves and deletions execute immediately and cannot be rejected. Before structural edits, read index and follow meta/.";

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
