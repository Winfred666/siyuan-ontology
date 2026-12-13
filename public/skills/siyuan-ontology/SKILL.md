---
name: siyuan-ontology
description: Open official OpenUI components by URI in the SiYuan plugin.
---

Use `openui://<ComponentName>?...` with the official component name (case-insensitive), original prop keys and `URLSearchParams` encoding for nested URLs, `&`, `#`, `?` and spaces. DSL arguments are positional in the Zod props object’s key order; URI keys are those same field names. URI values accepted as strings stay literal; other fields decode JSON before the component schema validates and applies defaults.

Use only the isolated feature workspace/API for development. Never edit `.sy` or live notes. Entrypoints: `src/frontend/siyuan/openui-block.tsx`, `src/frontend/siyuan/openui-uri.tsx`.
