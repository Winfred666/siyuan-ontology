# SiYuan ontology canvas plugin

Prefer self-explanatory code; keep documentation entry-only. See [development entrypoints](docs/development.md).

Native entrypoints: [frontend](src/frontend/siyuan/index.ts), [backend](src/backend/siyuan/index.ts). Keep frontend_core, backend_core and exec_provider host-agnostic; contracts contain shared types/schemas, not native SDK signatures.

Prefabs/helpers live flat in `src/frontend_prefabs/`; uppercase `.tsx` entries require one `openui://<ComponentName>?...` comment matching the default export’s `name`; `.ts` actions do not. Prefabs may use fetch, injected capabilities and frontend_core, never native/backend/exec_provider imports. Cores never import prefabs.

OpenUI source discovery, URI encoding and validated runtime edits: [packaged skill](public/skills/siyuan-ontology/SKILL.md). Use the isolated native vault copy, never live notes. No catalog or caller-managed compiler; preserve legacy saved modules/catalogs. [Remote governance](https://github.com/Winfred666/siyuan-ontology/issues/3) remains future work.
