# SiYuan ontology canvas plugin

Prefer self-explanatory code; keep documentation entry-only. See [development entrypoints](docs/development.md).

Native entrypoints: [frontend](src/frontend/siyuan/index.ts), [backend](src/backend/siyuan/index.ts). Keep frontend_core, backend_core and exec_provider host-agnostic; contracts contain shared types/schemas, not native SDK signatures.

OpenUI URI encoding: [packaged skill](public/skills/siyuan-ontology/SKILL.md). Use the isolated native vault copy, never live notes. [Remote governance](https://github.com/Winfred666/siyuan-ontology/issues/3) remains future work.
