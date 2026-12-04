# SiYuan ontology canvas plugin

Develop the plugin, not the SiYuan host. Use supplied SDK hooks and native APIs.

- `src/front/fcomponent/`: reusable UI components.
- `src/front/fgeneral/`: canvas composition and shared frontend logic.
- `src/front/design_token/`: scoped platform-neutral styling; reuse host theme values through adapter bindings.
- `src/back/`: platform-independent service behavior; the command companion must export `app` from `command_runtime.py`.
- `src/front_adapter/siyuan/`: frontend SDK, tab, event and persistence adapters, including its entrypoint.
- `src/back_adapter/siyuan/`: kernel SDK and lifecycle adapters, including its entrypoint.
- `src/contracts/`: platform-independent shared models, ports and capture types; one contracts owner.
- General owns dependency/build configuration, `scripts/`, tests and CI; manifest/lockfile have one owner.
- No separate docs workstream: only remove stale documentation unless explicitly requested.

Domain lint bans the case-insensitive text `siyuan` anywhere in `src/front/**`, `src/back/**` and any future `src/backend/**`, including comments and styles. Keep host names, link schemes and theme bindings in adapters.

Run `pnpm test` and `pnpm build` before integration. Use focused checks while editing.
ESLint limits executable lines to 300 per TS file, 400 per TSX file and 500 per test/MJS file.
Contracts are the exception: at most 60 nonblank lines per file, no comments or lint directives, only exported types/interfaces and type-only imports. Keep the protocol boring and mainstream; no runtime values, custom framework or re-export wrappers.
No inline lint overrides or TypeScript suppression comments. Line comments must be TODO follow-ups.
Keep types strict. Reuse existing code and remove superseded paths instead of adding compatibility layers.
The command companion uses the original OKF Python stack, FastAPI/Uvicorn, managed by `uv` in `scripts/runtime/`. `pnpm runtime:dev --port <port>` serves source; `pnpm runtime:serve --port <port>` serves the packaged copy. Both are foreground processes owned/stopped by the external supervisor, never spawned by Goja. No added auth or alternate command protocol.
Use scoped plugin CSS, never a global reset. Keep API credentials, logs and visual-review traces outside Git.

Deliver directly to `main` through the installed review/integration SoP. Never create or merge GitHub pull requests. Manual approval means the native Multica approval gate, not a PR. Temporary feature branches may hold review work; approved integration pushes `main` directly.
