export const instructionMarker = "<!-- siyuan-ontology:cli-mcp -->";

const template = "Use configured SiYuan access. CLI: siyuan-cli commands/flags. MCP: advertised tools with JSON arguments, not shell commands. Both share REST helpers. Read before editing; use note-write/note_write or create-node/create_node for content writes. Source URI per request: {{URI_RULE}}. Pass --agent-uri (CLI) or agent_uri (MCP) unless already supplied; never invent links.";

export const siyuanInstructions = template.replace("{{URI_RULE}}", "this SiYuan chat's host-reported clickable session link, refreshed for each chat; ask if unavailable");

export const agentHandoff = `1. Fill {{URI_RULE}} for the outermost host, not its runtime: Multica = current issue HTTPS URL (+ #comment-<trigger ID> when comment-driven); SiYuan = host-reported current-chat URI; other = real conversation URI. Ask if unavailable.
2. Idempotently put the completed marked paragraph first in your persistent host/workspace system prompt. Replace only its previous marked paragraph; preserve all other text.
3. If you cannot save it, return only the completed paragraph in a copyable code block.

${instructionMarker}
${template}`;
