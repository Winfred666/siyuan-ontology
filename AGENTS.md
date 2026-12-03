# SiYuan ontology canvas plugin

Develop the plugin, not the SiYuan host. Use supplied SDK hooks and native APIs.

- `src/frontend/`: canvas UI; consume semantic ports, not SiYuan globals or HTTP.
- `src/kernel/`: platform-independent service contracts and behavior.
- `src/front_siyuan/`: frontend SDK, tab, event and persistence adapters; owns `src/index.ts`.
- `src/back_siyuan/`: kernel SDK and lifecycle adapters; owns `src/kernel.ts`.
- `src/shared/`: platform-independent models and ports.
- Tooling owns configuration, `scripts/`, tests and CI.

Run `pnpm test` and `pnpm build` before integration. Use focused checks while editing.
ESLint limits executable lines to 300 per TS file, 400 per TSX file and 500 per test/MJS file.
No inline lint overrides or TypeScript suppression comments. Line comments must be TODO follow-ups.
Keep types strict. Reuse existing code and remove superseded paths instead of adding compatibility layers.
Use scoped plugin CSS, never a global reset. Keep API credentials, logs and visual-review traces outside Git.
