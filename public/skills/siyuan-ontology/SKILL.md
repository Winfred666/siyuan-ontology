---
name: siyuan-ontology
description: Discover OpenUI from prefab source and verify it against the running SiYuan plugin.
---

At the running `/plugin/private/{pluginName}`, GET `/prefabs` and `/prefabs/source/{filename}`. List/search with `curl`, `jq` and `rg`; inspect active Zod schemas, handlers and helpers before explaining behavior, calling source-declared capability endpoints, creating or fixing prefabs. Factory sources: `src/frontend_prefabs/`.

Use `openui://<ComponentName>?...` matching the default export’s `name` (host matching is case-insensitive), with original model keys and `URLSearchParams` encoding for nested URLs, `&`, `#`, `?` and spaces. Uppercase `.tsx` entries require one example comment; `.ts` actions have no URI protocol. DSL arguments are positional in the named Zod props/params object’s key order; URI keys are those same field names. URI values accepted as strings stay literal; other fields decode JSON before the same schema validates/applies defaults. Use typed arrays for Chart labels/values, Git checkouts and FileExplorer lines. Button action bindings use JSON; this does not create a `.ts` action URI protocol.

Create/fix via raw-source PUT `/prefabs/source/{filename}`. Shared validation: `src/backend/siyuan/prefab-validation.ts`; server-owned lint/compile publishes accepted CJS. Read source/CJS back, then reopen/reload and verify. No separate compiler/catalog.

Use only the isolated feature OKF/API for development; verify persisted source and rendered UI separately. Never edit `.sy` or live notes, or substitute local shell for source-declared HTTP capabilities. Block/layout entrypoints: `src/frontend/siyuan/openui-block.tsx`, `src/frontend_core/fcomponent/prefab-library.tsx`.
