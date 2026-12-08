---
name: siyuan-ontology
description: Discover OpenUI from prefab source and verify it against the running SiYuan plugin.
---

Read `src/frontend_prefabs/*.{ts,tsx}` in the matching source checkout. Uppercase files export OpenUI component/action definitions; lowercase files are private helpers. Inspect `defineComponent`/`defineAction`, Zod props/params, reactive fields and `onAction` handlers before authoring. Read the shared `Stack` layout in `src/frontend_core/fcomponent/prefab-library.tsx` and the native block syntax in `src/frontend/siyuan/openui-block.tsx`. Do not guess components, action signatures or state syntax from filenames alone.

Source is authoritative. Native startup imports uppercase entries and their styles directly. There is no catalog, schema file or substitute discovery manifest. Do not generate one or edit/delete legacy saved catalogs/modules. Settings lists read-only named links to each entry's canonical repository source on `main`, not the installed version. SiYuan hosts the compiled plugin, not these TypeScript sources. For version-specific authoring, obtain the matching source checkout; never invent `siyuan://` source links or standalone `.cjs` paths.

Prefabs may call HTTP `fetch` directly. They may also consume injected host capabilities and frontend_core, but must not import native `siyuan`, frontend/backend, backend_core or exec_provider implementations. Remote governance/anti-bypass is future [work](https://github.com/Winfred666/siyuan-ontology/issues/3), not a current security guarantee.

Use the actual running feature endpoint and isolated real OKF workspace supplied by the feature SoP for verification. Never write to the live note workspace during development. Read the current backend/CLI source and `siyuan-cli --help` for supported routes and payloads, rather than assuming a fixed port or an unavailable command. Use SiYuan's native `/mcp` or read-only SQL for discovery. Use supported HTTP operations for writes; do not edit `.sy` files or write SQL directly.

For each authored OpenUI view, send the intended operation over live HTTP, check the response, read the stored block/source back through the native API, then inspect the rendered native UI and any action result. Report HTTP acceptance, persisted source and rendering separately; a build or mocked test alone proves none of them. Inspect direct prefab HTTP requests when the behavior uses fetch. Route host commands through the configured `/exec` capability, without silently substituting agent-local shell execution.
