# Siyuan ontology

Map nested SiYuan notes on a canvas, review agent edits and adjust charts in place.

**[Quick install](https://github.com/Winfred666/siyuan-ontology/blob/main/README.md#quick-install)**

## Showcase

![SiYuan Ontology frame with Tide pools and Dune trail nested inside Field notes, beside Weekly sightings and Survey plan](asset/ontology-canvas.png)

*Parent notes become frames. Open a card to edit the original note.*

![Survey plan shows sunrise replacing noon beside its Pending entry](asset/diff-pending.png)

*Open a change from Pending to compare, accept or revert it.*

![Weekly sightings note with an editable OpenUI bar chart and Bar, Line and Pie controls](asset/openui-chart.png)

*Drag a bar to change its value or switch chart styles in the note.*

## Quick install

Requires SiYuan Desktop 3.8.5+, Git, Node.js 24+ and pnpm 11.4.0.

```sh
git clone https://github.com/Winfred666/siyuan-ontology.git
cd siyuan-ontology
pnpm install --frozen-lockfile
pnpm build
```

1. In **Settings → Marketplace → Downloaded → Plugin**, choose **Install local package** and select `package.zip` from the repository root.
2. Click **Confirm** or enable **Ontology Canvas** in the plugin list.
3. Click **Open Ontology Canvas** (the graph icon in the top toolbar).

If **Install local package** is missing, close SiYuan and unzip the package into `data/plugins/ontology/` in your workspace. Check that `plugin.json` is directly inside that folder, reopen SiYuan and continue at step 2.

**Optional:** The [command companion](docs/companion.md) (`src/exec_provider`) can run commands as your user. Keep it on loopback or behind trusted access controls.

[Development](docs/development.md) · [Native SDK](docs/kernel-plugin.md)
