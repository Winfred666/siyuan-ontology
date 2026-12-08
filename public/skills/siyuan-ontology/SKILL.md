---
name: siyuan-ontology
description: Discover OpenUI from prefab source and verify it against the running SiYuan plugin.
---

Read active TS/TSX through `GET /plugin/private/{pluginName}/prefabs` and `GET /plugin/private/{pluginName}/prefabs/source/{filename}`; the matching checkout supplies factory defaults in `src/frontend_prefabs/*.{ts,tsx}`. Uppercase files export OpenUI component/action definitions; lowercase files are cohesive private helpers. Inspect `defineComponent`/`defineAction`, Zod props/params, reactive fields and `onAction` handlers before authoring. Read the shared `Stack` layout in `src/frontend_core/fcomponent/prefab-library.tsx` and the native block syntax in `src/frontend/siyuan/openui-block.tsx`. Do not guess components, action signatures or state syntax from filenames alone.

Accepted runtime TS/TSX and backend-derived CJS define the active prefabs. The repository build packages factory TS/TSX/CSS and helpers for native compilation to CJS; it does not overwrite persistent runtime edits outside plugin assets. Native startup loads the backend inventory and accepted CJS with styles fresh on frontend reopen/reload. Settings links active local sources. Source PUT owns lint, compilation and publication; callers do not compile or publish separately. There is no catalog or substitute discovery manifest. Do not generate one or edit/delete legacy saved catalogs/modules. Never invent `siyuan://` source links.

Prefabs may call HTTP `fetch` directly. They may also consume injected host capabilities and frontend_core, but must not import native `siyuan`, frontend/backend, backend_core or exec_provider implementations. Remote governance/anti-bypass is future [work](https://github.com/Winfred666/siyuan-ontology/issues/3), not a current security guarantee.

Use the actual running feature endpoint and isolated real OKF workspace supplied by the feature SoP for verification. Never write to the live note workspace during development. Read the current backend/CLI source and `siyuan-cli --help` for supported routes and payloads, rather than assuming a fixed port or an unavailable command. Use SiYuan's native `/mcp` or read-only SQL for discovery. Use supported HTTP operations for writes; do not edit `.sy` files or write SQL directly.

For each authored OpenUI view, send the intended operation over live HTTP, check the response, read the stored block/source back through the native API, then inspect the rendered native UI and any action result. Report HTTP acceptance, persisted source and rendering separately; a build or mocked test alone proves none of them. Inspect direct prefab HTTP requests when the behavior uses fetch. Route host commands through the configured `/exec` capability, without silently substituting agent-local shell execution.
