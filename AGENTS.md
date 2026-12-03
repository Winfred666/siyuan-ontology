# SiYuan ontology canvas plugin

Develop the plugin, not the SiYuan host. Use supplied SDK hooks and native APIs.

- `src/front/`: canvas UI; consume semantic ports, not SiYuan globals or HTTP.
- `src/back/`: platform-independent service behavior.
- `src/front_adapter/siyuan/`: frontend SDK, tab, event and persistence adapters, including its entrypoint.
- `src/back_adapter/siyuan/`: kernel SDK and lifecycle adapters, including its entrypoint.
- `src/contracts/`: platform-independent shared models, ports and capture types; one contracts owner.
- Tooling owns configuration, `scripts/`, tests and CI.

Run `pnpm test` and `pnpm build` before integration. Use focused checks while editing.
ESLint limits executable lines to 300 per TS file, 400 per TSX file and 500 per test/MJS file.
No inline lint overrides or TypeScript suppression comments. Line comments must be TODO follow-ups.
Keep types strict. Reuse existing code and remove superseded paths instead of adding compatibility layers.
Use scoped plugin CSS, never a global reset. Keep API credentials, logs and visual-review traces outside Git.

Deliver directly to `main` through the installed review/integration SoP. Never create or merge GitHub pull requests. Manual approval means the native Multica approval gate, not a PR. Temporary feature branches may hold review work; approved integration pushes `main` directly.
