# SiYuan ontology canvas

A SiYuan plugin with an embedded React Flow canvas. Uses SiYuan's native tab and kernel plugin SDKs, built with Vite. Svelte 5 remains available for plugin UI.

- [Canvas usage and source reuse](docs/okf-canvas.md)
- [Native kernel plugin SDK](docs/kernel-plugin.md)
- [Plugin lifecycle](docs/plugin-lifecycle.md)

## Develop

Use Node 24+ and the pinned pnpm version. Run `pnpm install --frozen-lockfile`, `pnpm test` and `pnpm build`. Install the generated `dist/` using SiYuan's plugin workflow. `pnpm dev` watches frontend and kernel builds.

## Ownership

| Direction | Files | Responsibility |
| --- | --- | --- |
| front | `src/front/` | Canvas UI using injected semantic ports |
| back | `src/back/` | Platform-independent capture behavior |
| front_siyuan | `src/front_adapter/siyuan/` | Native tabs, events, menus, file adapter |
| back_siyuan | `src/back_adapter/siyuan/` | Native kernel lifecycle, storage, HTTP and RPC adapters |
| contracts | `src/contracts/` | Shared semantic ports, models and types |
| tooling | configs, tests, scripts | Lint, builds, manifest and lockfile |

Entrypoints, manifest and lockfile each have one owner. Agree semantic contracts before concurrent implementation. Native SDK imports and transport details stay in adapters.

ESLint enforces OKF-brain's file-size, comment and TypeScript protections. CI runs the same checks as local `pnpm test`.

Delivery is a direct push to `main` after native Multica review/approval. GitHub pull requests are not part of this workflow.
