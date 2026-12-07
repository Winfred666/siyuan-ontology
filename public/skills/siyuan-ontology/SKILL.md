---
name: siyuan-ontology
description: Read SiYuan quickly and route ontology mutations through the governed backend.
---

Use SiYuan's native `/mcp` for fast reads and read-only SQL queries.
Use `siyuan-cli` for every write, attribute/link change, layout action, OpenUI operation and `/exec` action. Never bypass it with native mutation APIs, direct SQL writes or note-file edits.

Target `ONTOLOGY_BACKEND_URL` (default `http://127.0.0.1:50572`). Run `siyuan-cli --help` for the available commands and payload options; consume its compact JSON responses. Backend governance owns validation and write invariants. Do not reproduce them in the agent or CLI.

For SiYuan's built-in AI, use the CLI's stdio MCP entrypoint to call the same backend routes. Do not generate loopback `http_request` blocks. Route host commands through `/exec`; never silently substitute local shell execution.
