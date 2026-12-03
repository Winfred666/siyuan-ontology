# OKF canvas in SiYuan

Click the **Open OKF Canvas** graph icon in SiYuan's top bar (or the plugin menu).
The plugin registers one native `addTab` type, `okf_canvas`, and unmounts its React
root when the tab closes or the plugin unloads. No iframe or separate host is used.

Enter a workspace `.canvas` path, for example `/data/storage/okf-brain.canvas`.
**Open** reads an existing file. **New** opens an existing file or starts an empty
canvas only if SiYuan reports a missing file (HTTP 404 or JSON `code: 404`). **Save** writes the loaded path, not a
partially edited path field. Edits are manual-save: save before closing the tab.
Read and write failures remain visible and do not replace the loaded document.

Drag cards, resize selected cards, edit text, or **Add text**. Drag the background
to select, use middle/right drag or Space to pan, and use the zoom controls or
minimap to navigate. Text is edited as Markdown source. File/link cards show their
references; embeds, group backgrounds and native SiYuan glue are outside this mount.
The [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) adapter retains all four node
kinds, edge endpoints/labels/colors, array order and unknown extension fields.

## Source reuse

Ported from [Winfred666/OKF-brain](https://github.com/Winfred666/OKF-brain/tree/5675a09)
with the project owner's instruction to reuse it:

- `src/app.tsx`: React Flow canvas composition, selection, dotted grid and controls.
- `src/components/tab/widget-node.tsx`: four-sided card handle shell.
- `src/components/tab/canvas-minimap.tsx`: responsive pannable minimap and cleanup.
- `src/components/tab/floating-edge{,-geometry}.ts{x,}`: boundary-aware edge geometry.

Only host contracts and theme tokens were adapted. OKF authentication, `/views`,
`/exec`, graph projection, chat, workspace chrome and node-prefab backends are not
imported. React, React DOM and React Flow use the same versions as that source.
React Flow's CSS is nested under `.okf-root`; no Tailwind or global reset is added.

Run `pnpm run test:canvas` for file-API and JSON round-trip tests, then
`pnpm install --frozen-lockfile && pnpm run check && pnpm run build && git diff --check`.
