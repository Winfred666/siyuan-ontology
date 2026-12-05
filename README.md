# SiYuan ontology canvas

A SiYuan plugin with an embedded React Flow canvas. Uses SiYuan's native tab and kernel plugin SDKs, built with Vite.

- [Native kernel plugin SDK](docs/kernel-plugin.md)
- [Plugin lifecycle](docs/plugin-lifecycle.md)

## Install

Download `package.zip` from [Releases](https://github.com/Winfred666/siyuan-ontology-canvas/releases). Extract the archive directly into `{workspace}/data/plugins/ontology/` and enable **OKF Ontology Canvas** in the downloaded plugins tab. The package includes frontend, `kernel.js` and `runtime/`; no source checkout or Node installation is needed.

- [Companion startup and desktop/Docker connections](docs/companion.md)
- Official [SiYuan setup](https://github.com/siyuan-note/siyuan#-download-setup), [plugin packaging](https://github.com/siyuan-note/plugin-sample#package) and [Docker hosting](https://github.com/siyuan-note/siyuan#docker-hosting).

## Releases

Manually run **Release** with `channel=rolling` for current `main`, or `channel=milestone` and an existing `v<x.y.z>` main tag. Run `pnpm update-version <x.y.z>` before tagging. Pushes never publish releases. For Bazaar, follow the [official instructions](https://github.com/siyuan-note/bazaar#submitting-a-bazaar-package).

## Develop

Use Node 24+ and the pinned pnpm version. Run `pnpm install --frozen-lockfile`, `pnpm test` and `pnpm build`. Install the generated `dist/` using SiYuan's plugin workflow. `pnpm dev` watches frontend and kernel builds.

## Ownership

| Direction | Files | Responsibility |
| --- | --- | --- |
| front | `src/front/` | Canvas UI using injected semantic ports |
| back | `src/back/` | Platform-independent capture behavior |
| front_siyuan | `src/front_adapter/siyuan/` | Native tabs, events, menus |
| back_siyuan | `src/back_adapter/siyuan/` | Native kernel lifecycle, storage, HTTP and RPC adapters |
| contracts | `src/contracts/` | Shared semantic ports, models and types |
| tooling | configs, tests, scripts | Lint, builds, manifest and lockfile |

Entrypoints, manifest and lockfile each have one owner. Agree semantic contracts before concurrent implementation. Native SDK imports and transport details stay in adapters.

ESLint enforces OKF-brain's file-size, comment and TypeScript protections. CI runs the same checks as local `pnpm test`.

Delivery is a direct push to `main` after native Multica review/approval. GitHub pull requests are not part of this workflow.
