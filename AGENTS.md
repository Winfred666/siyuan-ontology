# SiYuan ontology canvas plugin

Prefer self-explanatory code. Keep AGENTS.md and docs entry-only, with nearly no documentation or comments. See [development entrypoints](docs/development.md).

Native entrypoints: [frontend](src/frontend/siyuan/index.ts), [backend](src/backend/siyuan/index.ts).
Import `frontend_core` and `backend_core` directly; keep both and `exec_provider` host-agnostic.
Contracts share custom data and core capability protocols; native SDK/API signatures stay with their implementations.

Runtime components/actions and private helpers live flat in `src/frontend_prefabs/`; uppercase filenames are build entries. Consume injected host capabilities. Prefabs may use frontend_core; frontend_core must never import prefabs.
