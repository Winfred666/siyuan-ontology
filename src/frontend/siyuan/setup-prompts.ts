export const instructionMarker = "<!-- siyuan-ontology:cli-mcp -->";

export const siyuanInstructions = "Write nothing to SiYuan by default. Read /index and relevant /meta. Search notes and Pending. Never overwrite Pending. Skip known subjects unless the conclusion changed. Ignore extra details. No Git links, files, commands, tests, logs or raw scores. Use separate canonical notes: entity, protocol, issue (decision, evidence and cost). One sentence per type under 200 characters. Verify links. Use Ontology write_batch for notes and attr for user attributes. Verify results. Never alter provenance or review.";

const marked = instructionMarker + "\n" + siyuanInstructions;

export function setupInstructions(content: string) {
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
    return `1. Connect to ${endpoint} (Streamable HTTP). Use Settings → About → API token:\n   Authorization: Token <SIYUAN API TOKEN>
2. Pass agent_uri and agent_ontology_doc_uri explicitly on every write_batch per its schema.
3. Replace only the plugin-marked paragraph in your persistent host/workspace system prompt:\n\n${marked}`;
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
