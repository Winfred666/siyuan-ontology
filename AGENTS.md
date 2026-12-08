# SiYuan ontology canvas plugin

Prefer self-explanatory code. Keep AGENTS.md and docs entry-only, with nearly no documentation or comments. See [development entrypoints](docs/development.md).

Native entrypoints: [frontend](src/frontend/siyuan/index.ts), [backend](src/backend/siyuan/index.ts).
Import `frontend_core` and `backend_core` directly; keep both and `exec_provider` host-agnostic.
Contracts share custom data and core capability protocols; native SDK/API signatures stay with their implementations.

Runtime components/actions and private helpers live flat in `src/frontend_prefabs/`; uppercase filenames are build entries. Consume injected host capabilities. Prefabs may use frontend_core; frontend_core must never import prefabs.

Discover OpenUI from `src/frontend_prefabs/*.{ts,tsx}`: uppercase defaults define components/actions; lowercase files are helpers. Read their Zod props/params and action handlers before authoring. Native startup imports these entries directly, including styles; there is no catalog or discovery manifest. Leave legacy saved catalogs/modules untouched. Settings only lists named links to canonical `main` repository sources; links are not version-pinned and sources are not hosted by SiYuan.
Prefabs may use HTTP `fetch`; native `siyuan`, frontend/backend, backend_core and exec_provider imports remain forbidden. Injected capabilities remain available.
Verify authored OpenUI against the running feature's HTTP API, read back the stored source and inspect its rendered UI. Use the isolated real OKF copy, never live note data. See the [packaged skill](public/skills/siyuan-ontology/SKILL.md). Remote governance/anti-bypass is future [work](https://github.com/Winfred666/siyuan-ontology/issues/3), not a current guarantee.
